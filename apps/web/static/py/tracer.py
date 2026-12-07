import ast, io, sys
from collections import deque

FILE = "<solution>"

class StepLimit(BaseException):
    pass

# Two optional parameters were added to the tracer from SPEC.md (see DECISIONS.md):
#   env   - the globals to run in, so a prelude can be run in the same globals first
#   after - called with those globals inside the traced block, to trace a method call
# The hook, snap and enc logic is exactly as written in the spec.
def trace(source, max_steps=2000, max_items=200, env=None, after=None):
    steps, ids, keep = [], {}, []
    last_line = {}                      # frame -> line it ran most recently
    out = io.StringIO()

    def oid(o):                         # stable id; keep the object alive so ids are never reused
        if id(o) not in ids:
            ids[id(o)] = f"o{len(ids)}"
            keep.append(o)
        return ids[id(o)]

    def enc(v, heap):
        if v is None or isinstance(v, (bool, int, str)):
            return {"v": v}
        if isinstance(v, float):
            return {"v": repr(v)}       # inf and nan are not valid JSON
        if callable(v) or isinstance(v, type(sys)):
            return None
        k = oid(v)
        if k in heap:
            return {"ref": k}
        node = heap[k] = {"type": type(v).__name__}   # register first so cycles terminate
        if isinstance(v, (list, tuple, deque, set, frozenset)):
            node["items"] = [enc(x, heap) for x in list(v)[:max_items]]
            node["size"] = len(v)
        elif isinstance(v, dict):
            node["entries"] = [[enc(a, heap), enc(b, heap)] for a, b in list(v.items())[:max_items]]
            node["size"] = len(v)
        elif getattr(type(v), "__module__", "") == "__main__" and hasattr(v, "__dict__"):
            node["fields"] = {a: enc(b, heap) for a, b in vars(v).items()}
        else:
            node["repr"] = object.__repr__(v)
        return {"ref": k}

    def snap(frame, event, nxt, value=None):
        if len(steps) >= max_steps:
            raise StepLimit
        heap, stack, f = {}, [], frame
        while f:
            if f.f_code.co_filename == FILE:
                names = {n: enc(v, heap) for n, v in f.f_locals.items() if not n.startswith("__")}
                stack.append({"fn": f.f_code.co_name, "vars": {n: v for n, v in names.items() if v}})
            f = f.f_back
        step = {"event": event, "ran": last_line.get(frame), "next": nxt,
                "stack": stack[::-1], "heap": heap, "stdout": out.getvalue()}
        if event == "return":
            step["value"] = enc(value, heap)
        if event == "exception":
            step["error"] = f"{value[0].__name__}: {value[1]}"
        steps.append(step)

    def hook(frame, event, arg):
        if frame.f_code.co_filename != FILE:
            return None
        if event == "line":             # fires BEFORE the line runs
            snap(frame, "line", frame.f_lineno)
            last_line[frame] = frame.f_lineno
        elif event in ("return", "exception"):
            snap(frame, event, None, arg)
        return hook

    code = compile(ast.parse(source), FILE, "exec")
    error, real = None, sys.stdout
    sys.stdout = out
    sys.settrace(hook)
    try:
        g = env if env is not None else {"__name__": "__main__"}
        exec(code, g)
        if after is not None:
            after(g)
    except StepLimit:
        error = "step_limit"
    except BaseException as e:
        error = f"{type(e).__name__}: {e}"
    finally:
        sys.settrace(None)
        sys.stdout = real
    return {"steps": steps, "error": error, "stdout": out.getvalue()}
