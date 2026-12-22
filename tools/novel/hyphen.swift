// Where words may be hyphenated, from the system's own dictionaries:
//   swift hyphen.swift de_DE < words     -> a line a word: the offsets, "4,7"
import Foundation

let locale = Locale(identifier: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "de_DE") as CFLocale
guard CFStringIsHyphenationAvailableForLocale(locale) else {
    FileHandle.standardError.write("no hyphenation for this locale\n".data(using: .utf8)!)
    exit(1)
}
while let word = readLine() {
    let s = word as CFString
    let all = CFRange(location: 0, length: CFStringGetLength(s))
    var points: [Int] = []
    var before = all.length
    while before > 0 {
        let p = CFStringGetHyphenationLocationBeforeIndex(s, before, all, 0, locale, nil)
        if p == kCFNotFound || p <= 0 || p >= before { break }
        points.append(p)
        before = p
    }
    print(points.reversed().map(String.init).joined(separator: ","))
}
