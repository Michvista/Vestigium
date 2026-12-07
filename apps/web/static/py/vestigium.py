"""Vestigium runner: prelude, LeetCode input handling, static analysis and the driver.

Everything here runs outside the traced file, so none of it shows up as a step.
The user's code is traced by tracer.trace under the filename "<solution>".
"""
import ast, io, json, sys, tokenize

from tracer import trace

PRELUDE_FILE = "<prelude>"

PRELUDE = '''
import collections, heapq, math, bisect, itertools, functools, string, re
from collections import deque, defaultdict, Counter, OrderedDict
from heapq import heappush, heappop, heapify, heappushpop, heapreplace, nlargest, nsmallest
from functools import lru_cache, cache, reduce
from itertools import accumulate, permutations, combinations, product
from bisect import bisect_left, bisect_right, insort
from math import inf, gcd, sqrt, floor, ceil, comb, factorial
from typing import List, Optional, Dict, Set, Tuple, Deque, Any, Union

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next
    def __repr__(self):
        return f"ListNode({self.val})"

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right
    def __repr__(self):
        return f"TreeNode({self.val})"

class Node:
    def __init__(self, val=0, neighbors=None, children=None, next=None, left=None, right=None):
        self.val = val
        if neighbors is not None:
            self.neighbors = neighbors
        if children is not None:
            self.children = children
'''

def make_env():
    """Globals for the user's code. Prelude names live in a private builtins dict,
    so they are available to the code but never listed as the user's variables."""
    import builtins
    pre = {"__name__": "__main__"}
    exec(compile(PRELUDE, PRELUDE_FILE, "exec"), pre)
    names = {k: v for k, v in pre.items() if not k.startswith("__")}
    return {"__name__": "__main__", "__builtins__": {**builtins.__dict__, **names}}


# ---------------------------------------------------------------- inputs

def parse_input(text):
    """ast.literal_eval after turning null/true/false into Python, outside quotes only."""
    text = text.strip()
    if not text:
        raise ValueError("empty input")
    swap = {"null": "None", "true": "True", "false": "False"}
    toks = []
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        if tok.type == tokenize.NAME and tok.string in swap:
            tok = tok._replace(string=swap[tok.string])
        toks.append(tok)
    fixed = tokenize.untokenize(toks)
    return ast.literal_eval(fixed.strip())


def cls(env, name):
    return env.get(name) or env["__builtins__"].get(name)


def build_list(env, vals):
    if vals is None:
        return None
    dummy = cur = cls(env, "ListNode")(0)
    for v in vals:
        cur.next = cls(env, "ListNode")(v)
        cur = cur.next
    return dummy.next


def build_tree(env, vals):
    """LeetCode level order. [1,null,2,3] -> 1 with right child 2, whose left child is 3."""
    if not vals or vals[0] is None:
        return None
    T = cls(env, "TreeNode")
    root = T(vals[0])
    queue, i = [root], 1
    qi = 0
    while qi < len(queue) and i < len(vals):
        node = queue[qi]
        qi += 1
        if i < len(vals) and vals[i] is not None:
            node.left = T(vals[i])
            queue.append(node.left)
        i += 1
        if i < len(vals) and vals[i] is not None:
            node.right = T(vals[i])
            queue.append(node.right)
        i += 1
    return root


def convert(env, value, annotation):
    ann = annotation or ""
    if "TreeNode" in ann:
        if ann.replace(" ", "").startswith(("List[", "list[")) and isinstance(value, list) and value and isinstance(value[0], list):
            return [build_tree(env, v) for v in value]
        return build_tree(env, value)
    if "ListNode" in ann:
        if ann.replace(" ", "").startswith(("List[", "list[")) and isinstance(value, list) and (not value or isinstance(value[0], list) or value[0] is None):
            return [build_list(env, v) for v in value]
        return build_list(env, value)
    return value


def serialize(env, v, depth=0):
    """Turn a return value into LeetCode-style text."""
    T, L = cls(env, "TreeNode"), cls(env, "ListNode")
    if L is not None and isinstance(v, L):
        out, seen = [], set()
        while v is not None and id(v) not in seen and len(out) < 1000:
            seen.add(id(v))
            out.append(v.val)
            v = v.next
        return out
    if T is not None and isinstance(v, T):
        out, q, qi = [], [v], 0
        while qi < len(q) and len(out) < 2000:
            n = q[qi]
            qi += 1
            if n is None:
                out.append(None)
                continue
            out.append(n.val)
            q.append(n.left)
            q.append(n.right)
        while out and out[-1] is None:
            out.pop()
        return out
    if depth < 20 and isinstance(v, (list, tuple, set, frozenset)):
        return [serialize(env, x, depth + 1) for x in v]
    if depth < 20 and isinstance(v, dict):
        return {str(k): serialize(env, x, depth + 1) for k, x in v.items()}
    return v


def to_text(env, v):
    s = serialize(env, v)
    try:
        return json.dumps(s, separators=(",", ":"))
    except (TypeError, ValueError):
        return repr(v)


# ---------------------------------------------------------------- shape of the code

def detect(source):
    """Work out whether this is a plain script, a Solution class or a design class."""
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return {"mode": "script", "params": []}
    classes = [n for n in tree.body if isinstance(n, ast.ClassDef)]
    other = [n for n in tree.body if not isinstance(n, (ast.ClassDef, ast.FunctionDef, ast.Import, ast.ImportFrom, ast.Expr, ast.Assign, ast.AnnAssign))]
    calls_at_top = [n for n in tree.body if isinstance(n, ast.Expr) and not isinstance(n.value, ast.Constant)]
    for c in classes:
        if c.name == "Solution":
            methods = [m for m in c.body if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef)) and not m.name.startswith("_")]
            if not methods:
                break
            m = methods[-1]  # helpers usually come first, the entry point is the last public method
            # prefer a method that is not called by another method (the entry point)
            called = {n.func.attr for n in ast.walk(c) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)}
            entry = [x for x in methods if x.name not in called]
            if entry:
                m = entry[0]
            params = []
            for a in m.args.args[1:]:
                params.append({"name": a.arg, "annotation": ast.unparse(a.annotation) if a.annotation else ""})
            return {"mode": "solution", "className": "Solution", "method": m.name, "params": params,
                    "methods": [x.name for x in methods]}
    if classes and not other and not calls_at_top:
        design = [c for c in classes if any(isinstance(m, ast.FunctionDef) and not m.name.startswith("_") for m in c.body)]
        if design:
            c = design[-1]
            init = next((m for m in c.body if isinstance(m, ast.FunctionDef) and m.name == "__init__"), None)
            ctor = [a.arg for a in init.args.args[1:]] if init else []
            return {"mode": "design", "className": c.name, "params": [], "ctor": ctor,
                    "methods": [m.name for m in c.body if isinstance(m, ast.FunctionDef) and not m.name.startswith("_")]}
    return {"mode": "script", "params": []}


# ---------------------------------------------------------------- static analysis

BINOPS = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.FloorDiv: "//"}
BITOPS = (ast.BitAnd, ast.BitOr, ast.BitXor, ast.LShift, ast.RShift)


def rexpr(n):
    """A restricted expression the page may evaluate itself: names, numbers, + - * //, indexing."""
    if isinstance(n, ast.Name):
        return {"n": n.id}
    if isinstance(n, ast.Constant) and isinstance(n.value, (int, str)) and not isinstance(n.value, bool):
        return {"c": n.value}
    if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
        a = rexpr(n.operand)
        return {"op": "neg", "a": a} if a else None
    if isinstance(n, ast.BinOp) and type(n.op) in BINOPS:
        a, b = rexpr(n.left), rexpr(n.right)
        return {"op": BINOPS[type(n.op)], "a": a, "b": b} if a and b else None
    if isinstance(n, ast.Subscript) and not isinstance(n.slice, ast.Slice):
        a, i = rexpr(n.value), rexpr(n.slice)
        return {"sub": a, "i": i} if a and i else None
    if isinstance(n, ast.Attribute):
        a = rexpr(n.value)
        return {"attr": a, "f": n.attr} if a else None
    if isinstance(n, ast.Tuple):
        parts = [rexpr(e) for e in n.elts]
        return {"tup": parts} if all(parts) else None
    return None


def base_name(n):
    """nums -> 'nums', self.dp -> 'self.dp', grid[r] -> 'grid'."""
    while isinstance(n, ast.Subscript):
        n = n.value
    if isinstance(n, ast.Name):
        return n.id
    if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name):
        return f"{n.value.id}.{n.attr}"
    return None


def simple_name(n):
    if isinstance(n, ast.Name):
        return n.id
    if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name):
        return f"{n.value.id}.{n.attr}"
    return None


def index_names(s):
    """Names that act as an index: nums[i], nums[i + 1], nums[i - 1]."""
    if isinstance(s, ast.Name):
        return [s.id]
    if isinstance(s, ast.BinOp) and isinstance(s.op, (ast.Add, ast.Sub)):
        out = []
        for side in (s.left, s.right):
            if isinstance(side, ast.Name):
                out.append(side.id)
        return out if any(isinstance(x, ast.Constant) for x in (s.left, s.right)) else []
    return []


def subs_of(n, name):
    return [x for x in ast.walk(n) if isinstance(x, ast.Subscript) and base_name(x) == name]


def analyze(source):
    tree = ast.parse(source)
    seg = lambda n: ast.get_source_segment(source, n) or ""
    a = {
        "indexVars": {}, "gridVars": {}, "methods": {}, "heaps": [], "sortLike": [], "dpLike": [],
        "builtFrom": {}, "mids": [], "bitOps": False, "conds": {}, "loops": [], "funcs": [],
        "recursive": [], "params": {}, "lines": {}, "lineCount": len(source.splitlines()), "names": [],
    }
    lines = a["lines"]

    def line(n):
        return lines.setdefault(str(n.lineno), {"subs": [], "lookups": [], "dp": [], "calls": []})

    def add(d, k, v):
        lst = d.setdefault(k, [])
        if v not in lst:
            lst.append(v)

    heapq_funcs = {"heappush", "heappop", "heapify", "heappushpop", "heapreplace"}
    moves, computes, compares = set(), set(), set()

    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and n.id not in a["names"]:
            a["names"].append(n.id)
        if isinstance(n, ast.Subscript) and not isinstance(n.slice, ast.Slice):
            b = simple_name(n.value)
            if b:
                for nm in index_names(n.slice):
                    add(a["indexVars"], b, nm)
            if isinstance(n.value, ast.Subscript):
                g = simple_name(n.value.value)
                r, c = n.value.slice, n.slice
                if g and isinstance(r, ast.Name) and isinstance(c, ast.Name):
                    pair = [r.id, c.id]
                    add(a["gridVars"], g, pair)
            c, i = rexpr(n.value), rexpr(n.slice)
            if c and i and hasattr(n, "lineno"):
                line(n)["subs"].append({"c": c, "i": i, "store": isinstance(n.ctx, ast.Store)})
        elif isinstance(n, ast.Call):
            f = n.func
            if isinstance(f, ast.Attribute):
                owner = simple_name(f.value)
                if owner == "heapq" and f.attr in heapq_funcs and n.args:
                    b = simple_name(n.args[0])
                    if b and b not in a["heaps"]:
                        a["heaps"].append(b)
                elif owner:
                    add(a["methods"], owner, f.attr)
                    if f.attr == "get" and n.args:
                        k = rexpr(n.args[0])
                        c = rexpr(f.value)
                        if k and c:
                            line(n)["lookups"].append({"c": c, "k": k, "how": "get"})
            elif isinstance(f, ast.Name):
                if f.id in heapq_funcs and n.args:
                    b = simple_name(n.args[0])
                    if b and b not in a["heaps"]:
                        a["heaps"].append(b)
                line(n)["calls"].append(f.id)
        elif isinstance(n, ast.Compare):
            for op, right in zip(n.ops, n.comparators):
                if isinstance(op, (ast.In, ast.NotIn)):
                    k, c = rexpr(n.left), rexpr(right)
                    if k and c:
                        line(n)["lookups"].append({"c": c, "k": k, "how": "in"})
            sides = [n.left] + list(n.comparators)
            for s in sides:
                b = base_name(s) if isinstance(s, ast.Subscript) else None
                if b:
                    compares.add(b)
        elif isinstance(n, (ast.BinOp, ast.AugAssign)) and isinstance(n.op, BITOPS):
            a["bitOps"] = True
        elif isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Invert):
            a["bitOps"] = True
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            a["funcs"].append(n.name)
            args = n.args
            a["params"][n.name] = [x.arg for x in args.posonlyargs + args.args + args.kwonlyargs] + \
                ([args.vararg.arg] if args.vararg else []) + ([args.kwarg.arg] if args.kwarg else [])
            for c in ast.walk(n):
                if isinstance(c, ast.Call):
                    nm = c.func.id if isinstance(c.func, ast.Name) else (c.func.attr if isinstance(c.func, ast.Attribute) and isinstance(c.func.value, ast.Name) and c.func.value.id == "self" else None)
                    if nm == n.name and n.name not in a["recursive"]:
                        a["recursive"].append(n.name)
        elif isinstance(n, (ast.For, ast.While, ast.AsyncFor)):
            a["loops"].append(n.lineno)

        if isinstance(n, (ast.If, ast.While)):
            text = seg(n.test)
            kind = "while" if isinstance(n, ast.While) else ("elif" if source.splitlines()[n.lineno - 1].lstrip().startswith("elif") else "if")
            body_start = n.body[0].lineno
            body_end = max(getattr(x, "end_lineno", x.lineno) for x in n.body)
            a["conds"][str(n.test.lineno)] = {"text": text, "kind": kind, "body": [body_start, body_end],
                                             "orelse": n.orelse[0].lineno if n.orelse else None}

        if isinstance(n, (ast.Assign, ast.AugAssign, ast.AnnAssign)):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            value = n.value
            if value is None:
                continue
            flat = []
            for t in targets:
                flat.extend(t.elts if isinstance(t, (ast.Tuple, ast.List)) else [t])
            for t in flat:
                if isinstance(t, ast.Subscript):
                    x = base_name(t)
                    if not x:
                        continue
                    reads_self = subs_of(value, x) or (isinstance(n, ast.AugAssign) and False)
                    if isinstance(n, ast.AugAssign):
                        reads_self = subs_of(value, x)
                        if reads_self:
                            computes.add(x)
                            line(n)["dp"].append(x)
                        others = {base_name(s) for s in ast.walk(value) if isinstance(s, ast.Subscript)} - {x, None}
                        for o in others:
                            add(a["builtFrom"], x, o)
                        continue
                    if reads_self:
                        pure_move = all(isinstance(e, (ast.Subscript, ast.Name, ast.Constant)) for e in (value.elts if isinstance(value, ast.Tuple) else [value]))
                        if pure_move:
                            moves.add(x)
                        else:
                            computes.add(x)
                            line(n)["dp"].append(x)
                    others = {base_name(s) for s in ast.walk(value) if isinstance(s, ast.Subscript)} - {x, None}
                    for o in others:
                        if not (isinstance(value, ast.Subscript) and len(flat) == 1 and False):
                            add(a["builtFrom"], x, o)
            # mid = (lo + hi) // 2, mid = lo + (hi - lo) // 2
            if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name):
                divs = [x for x in ast.walk(value) if isinstance(x, ast.BinOp) and isinstance(x.op, (ast.FloorDiv, ast.RShift))]
                names = [x.id for x in ast.walk(value) if isinstance(x, ast.Name)]
                uniq = []
                for nm in names:
                    if nm not in uniq:
                        uniq.append(nm)
                if divs and len(uniq) == 2 and n.targets[0].id not in uniq:
                    a["mids"].append({"mid": n.targets[0].id, "lo": uniq[0], "hi": uniq[1]})

    a["sortLike"] = sorted(x for x in moves if x in compares)
    a["dpLike"] = sorted(computes)
    a["loops"].sort()
    return a


# ---------------------------------------------------------------- the driver

def run(source, info_json="{}", inputs_json="{}", max_steps=2000):
    info = json.loads(info_json)
    inputs = json.loads(inputs_json)
    mode = info.get("mode", "script")
    try:
        ast.parse(source)
    except SyntaxError as e:
        return json.dumps({"syntaxError": {"line": e.lineno or 1, "col": e.offset or 0, "msg": e.msg}})

    env = make_env()
    after = None
    try:
        if mode == "solution":
            args = []
            for p in info.get("params", []):
                raw = inputs.get(p["name"], "")
                try:
                    val = parse_input(raw)
                except Exception as e:
                    return json.dumps({"inputError": {"param": p["name"], "msg": f"could not read {p['name']}: {e}"}})
                args.append(convert(env, val, p.get("annotation")))
            method = info["method"]

            def after(g):
                obj = g["Solution"]()
                res = getattr(obj, method)(*args)
                print(to_text(g, res if res is not None or not args else args[0]))

        elif mode == "design":
            try:
                ops = parse_input(inputs.get("operations", ""))
                argl = parse_input(inputs.get("arguments", ""))
            except Exception as e:
                return json.dumps({"inputError": {"param": "operations", "msg": f"could not read the operations: {e}"}})
            if not isinstance(ops, list) or not isinstance(argl, list) or len(ops) != len(argl):
                return json.dumps({"inputError": {"param": "operations", "msg": "operations and arguments must be two lists of the same length"}})

            def after(g):
                out, inst = [], None
                for op, a in zip(ops, argl):
                    if inst is None:
                        inst = g[op](*a)
                        out.append(None)
                    else:
                        out.append(getattr(inst, op)(*a))
                print(to_text(g, out))
    except Exception as e:  # input conversion problems
        return json.dumps({"inputError": {"param": "", "msg": str(e)}})

    result = trace(source, max_steps=max_steps, env=env, after=after)
    result["analysis"] = analyze(source)
    result["info"] = info
    return json.dumps(result, allow_nan=False)
