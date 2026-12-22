"""The same work asked for by many at once, done once (a single flight).

    Flights().run(key, make) -> make()'s result, or its error

Of the threads that call run() with the same key while one of them is in make(), only that one
runs it: the others wait and take its result (or raise its error). Once it is done the key is free
again: a call after that runs make() anew (a result worth keeping is kept by the caller, in a cache
looked in before run(), and again at the head of make(), for a call that came in just as the last
run ended)."""
import threading


class Flights:
    def __init__(self):
        self.lock = threading.Lock()
        self.cur = {}                         # key -> [done, result, error] of the run in hand

    def run(self, key, make):
        with self.lock:
            f = self.cur.get(key)
            mine = f is None
            if mine:
                f = self.cur[key] = [threading.Event(), None, None]
        if not mine:
            f[0].wait()
            if f[2] is not None:
                raise f[2]
            return f[1]
        try:
            f[1] = make()
            return f[1]
        except BaseException as e:
            f[2] = e
            raise
        finally:
            with self.lock:
                del self.cur[key]
            f[0].set()
