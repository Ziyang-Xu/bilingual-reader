// cloudctl: what the system knows of a cloud-backed file (Google Drive for Desktop, iCloud Drive: macOS
// File Provider), asked without opening it, and the two things one may ask of it: download, evict.
//
//   cloudctl status <path>     one line of JSON; reads metadata only (never downloads the file)
//   cloudctl download <path>   ask the provider to download the file now (returns at once; poll status)
//   cloudctl evict <path>      give the local copy back (the file stays in the cloud as a 0-byte stub);
//                              refused unless the provider says the file is fully uploaded
//   cloudctl evict --dry-run <path>   say what would be done
//
// status keys: path, exists, regular, size, blocks, flags (st_flags), dataless (SF_DATALESS: a stub, nothing
// local), ubiquitous (the provider tracks it), download ("current" | "downloaded" | "notDownloaded" | null),
// uploaded (true / false / null when the provider does not say), uploading, downloading, errors.
// Exit: 0 done, 2 usage, 3 no such file, 4 the system refused, 5 refused because not uploaded.
//
// Built once to cache/bin/cloudctl (cloud.cloudctl_bin()): swiftc -O tools/library/cloudctl.swift
import Foundation

let SF_DATALESS: UInt32 = 0x40000000

func fail(_ msg: String, _ code: Int32) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(code)
}

func lstatOf(_ path: String) -> stat? {
    var st = stat()
    return lstat(path, &st) == 0 ? st : nil
}

func jsonString(_ v: Any?) -> String {
    guard let v = v else { return "null" }
    if let b = v as? Bool { return b ? "true" : "false" }
    if let n = v as? Int { return String(n) }
    if let n = v as? UInt32 { return String(n) }
    if let n = v as? Int64 { return String(n) }
    if let s = v as? String {
        let data = try? JSONSerialization.data(withJSONObject: [s], options: [])
        let arr = String(data: data ?? Data(), encoding: .utf8) ?? "[\"\"]"
        return String(arr.dropFirst().dropLast())          // the JSON string, with its escapes
    }
    return "null"
}

struct Status {
    var path: String
    var exists = false, regular = false, dataless = false, ubiquitous = false
    var size: Int64 = 0, blocks: Int64 = 0
    var flags: UInt32 = 0
    var download: String? = nil
    var uploaded: Bool? = nil, uploading: Bool? = nil, downloading: Bool? = nil
    var errors: [String] = []

    var json: String {
        let pairs: [(String, Any?)] = [
            ("path", path), ("exists", exists), ("regular", regular), ("size", size), ("blocks", blocks),
            ("flags", Int64(flags)), ("dataless", dataless), ("ubiquitous", ubiquitous), ("download", download),
            ("uploaded", uploaded), ("uploading", uploading), ("downloading", downloading),
        ]
        var parts = pairs.map { "\"\($0.0)\":\(jsonString($0.1))" }
        parts.append("\"errors\":[" + errors.map { jsonString($0) }.joined(separator: ",") + "]")
        return "{" + parts.joined(separator: ",") + "}"
    }
}

func statusOf(_ path: String) -> Status {
    var s = Status(path: path)
    guard let st = lstatOf(path) else { return s }
    s.exists = true
    s.regular = (st.st_mode & S_IFMT) == S_IFREG
    s.size = Int64(st.st_size)
    s.blocks = Int64(st.st_blocks)
    s.flags = st.st_flags
    s.dataless = (st.st_flags & SF_DATALESS) != 0
    let url = URL(fileURLWithPath: path)
    let keys: Set<URLResourceKey> = [
        .isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey, .ubiquitousItemIsUploadedKey,
        .ubiquitousItemIsUploadingKey, .ubiquitousItemIsDownloadingKey,
        .ubiquitousItemDownloadingErrorKey, .ubiquitousItemUploadingErrorKey,
    ]
    // (resourceValues reads attributes the file system already has: it opens nothing, downloads nothing)
    guard let v = try? url.resourceValues(forKeys: keys) else { return s }
    s.ubiquitous = v.isUbiquitousItem ?? false
    if let d = v.ubiquitousItemDownloadingStatus {
        switch d {
        case .current: s.download = "current"
        case .downloaded: s.download = "downloaded"
        case .notDownloaded: s.download = "notDownloaded"
        default: s.download = d.rawValue
        }
    }
    s.uploaded = v.ubiquitousItemIsUploaded
    s.uploading = v.ubiquitousItemIsUploading
    s.downloading = v.ubiquitousItemIsDownloading
    if let e = v.ubiquitousItemDownloadingError { s.errors.append("download: \(e.localizedDescription)") }
    if let e = v.ubiquitousItemUploadingError { s.errors.append("upload: \(e.localizedDescription)") }
    return s
}

var args = Array(CommandLine.arguments.dropFirst())
guard let cmd = args.first else { fail("usage: cloudctl status|download|evict [--dry-run] <path>", 2) }
args.removeFirst()
let dry = args.contains("--dry-run")
args.removeAll { $0 == "--dry-run" }
guard let path = args.first, args.count == 1 else { fail("usage: cloudctl \(cmd) [--dry-run] <path>", 2) }

switch cmd {
case "status":
    let s = statusOf(path)
    print(s.json)
    exit(s.exists ? 0 : 3)
case "download":
    let s = statusOf(path)
    guard s.exists else { fail("no such file: \(path)", 3) }
    if dry { print("would download \(path)"); exit(0) }
    do {
        try FileManager.default.startDownloadingUbiquitousItem(at: URL(fileURLWithPath: path))
        print(statusOf(path).json)
    } catch {
        fail("cannot ask for the download: \(error.localizedDescription)", 4)
    }
case "evict":
    let s = statusOf(path)
    guard s.exists else { fail("no such file: \(path)", 3) }
    guard s.regular else { fail("not a regular file: \(path)", 4) }
    if s.dataless { print(s.json); exit(0) }                // (already a stub: nothing to give back)
    // never give back a copy the cloud may not have yet
    guard s.uploaded == true else { fail("not uploaded (uploaded=\(String(describing: s.uploaded)), uploading=\(String(describing: s.uploading))): \(path)", 5) }
    if dry { print("would evict \(path)"); exit(0) }
    do {
        try FileManager.default.evictUbiquitousItem(at: URL(fileURLWithPath: path))
        print(statusOf(path).json)
    } catch {
        fail("cannot evict: \(error.localizedDescription)", 4)
    }
default:
    fail("unknown command \(cmd); usage: cloudctl status|download|evict [--dry-run] <path>", 2)
}
