// What is read from the reader's own server, asked for again when nobody answers. The server starts itself again in its place when its code has
// changed (serve.py watch_sources), and for a second there is no one at the door: a page asked for in that second was lost, and with it, half way
// from one book to another, the book: the desk stood empty from then on. So what is only read (or written whole, PUT) is asked for again after a
// moment, some seven seconds in all; an answer that says no is an answer, and what is written once (POST) is never sent twice.
(() => {
  const ask = window.fetch.bind(window), WAITS = [250, 500, 1000, 2000, 3000];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.fetch = async (what, how) => {
    const url = typeof what === 'object' && 'url' in what ? what : { url: String(what), method: 'GET' };
    const may = /^(GET|HEAD|PUT)$/i.test(how?.method || url.method) && new URL(url.url, location.href).origin === location.origin
      && !(typeof what === 'object' && 'body' in what && what.body);           // (a Request's body is read only once)
    for (let i = 0; ; i++) {
      try { return await ask(what, how); }
      catch (e) {
        // (TypeError: no answer. Called off by the page itself, an AbortError, it is called off)
        if (!may || !(e instanceof TypeError) || how?.signal?.aborted || i === WAITS.length) throw e;
      }
      await wait(WAITS[i]);
    }
  };
})();
