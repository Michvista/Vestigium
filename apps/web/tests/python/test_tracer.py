"""The tracer tests from SPEC.md, run with CPython: python3 -m unittest discover tests/python"""
import json, os, sys, unittest

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, "..", "..", "static", "py"))
from tracer import trace  # noqa: E402
import vestigium  # noqa: E402


def heap_value(step, name):
    frame = step["stack"][-1]
    ref = frame["vars"][name]["ref"]
    return [x["v"] for x in step["heap"][ref]["items"]]


class TracerSpec(unittest.TestCase):
    def test_picture_belongs_to_ran(self):
        r = trace("nums=[3,1,2]\nnums[0]=9\n")
        step = next(s for s in r["steps"] if s["ran"] == 2)
        self.assertEqual(heap_value(step, "nums"), [9, 1, 2])

    def test_step_limit_keeps_steps(self):
        r = trace("i = 0\nwhile True:\n    i += 1\n")
        self.assertEqual(r["error"], "step_limit")
        self.assertEqual(len(r["steps"]), 2000)

    def test_factorial_depth(self):
        src = "def f(n):\n    if n <= 1:\n        return 1\n    return n * f(n - 1)\nprint(f(4))\n"
        r = trace(src)
        self.assertEqual(max(len(s["stack"]) for s in r["steps"]), 5)
        self.assertEqual(r["stdout"], "24\n")

    def test_linked_list_cycle_does_not_hang(self):
        src = ("class N:\n    def __init__(self, v):\n        self.v = v\n        self.next = None\n"
               "a = N(1)\nb = N(2)\na.next = b\nb.next = a\nx = 1\n")
        r = trace(src)
        self.assertIsNone(r["error"])
        last = r["steps"][-1]
        json.dumps(last)

    def test_inf_is_valid_json(self):
        r = trace("x = [float('inf'), float('nan'), 1.5]\ny = 1\n")
        text = json.dumps(r, allow_nan=False)
        self.assertIn('"inf"', text)

    def test_index_error_marks_line_2(self):
        r = trace("x=[1]\nx[5]\n")
        exc = [s for s in r["steps"] if s["event"] == "exception"]
        self.assertEqual(exc[0]["ran"], 2)
        self.assertIn("IndexError", exc[0]["error"])
        self.assertIn("IndexError", r["error"])

    def test_syntax_error_on_its_line(self):
        out = json.loads(vestigium.run("x = 1\ny = (\n"))
        self.assertEqual(out["syntaxError"]["line"], 2)


class LeetCodeSpec(unittest.TestCase):
    def test_tree_from_list(self):
        env = vestigium.make_env()
        root = vestigium.build_tree(env, vestigium.parse_input("[1,null,2,3]"))
        self.assertEqual(root.val, 1)
        self.assertIsNone(root.left)
        self.assertEqual(root.right.val, 2)
        self.assertEqual(root.right.left.val, 3)

    def test_parse_input_keeps_quoted_text(self):
        self.assertEqual(vestigium.parse_input('["null", null, true, "false"]'), ["null", None, True, "false"])

    def test_solution_class(self):
        src = ("class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n"
               "        seen = {}\n        for i, n in enumerate(nums):\n            if target - n in seen:\n"
               "                return [seen[target - n], i]\n            seen[n] = i\n")
        info = vestigium.detect(src)
        self.assertEqual(info["mode"], "solution")
        self.assertEqual([p["name"] for p in info["params"]], ["nums", "target"])
        out = json.loads(vestigium.run(src, json.dumps(info), json.dumps({"nums": "[2,7,11,15]", "target": "9"})))
        self.assertIsNone(out["error"])
        self.assertEqual(out["stdout"].strip().splitlines()[-1], "[0,1]")
        # no prelude lines were traced and line numbers are the user's
        self.assertTrue(all((s["next"] or 0) <= 7 and (s["ran"] or 0) <= 7 for s in out["steps"]))

    def test_none_return_prints_first_argument(self):
        src = ("class Solution:\n    def reverseString(self, s: List[str]) -> None:\n"
               "        s.reverse()\n")
        info = vestigium.detect(src)
        out = json.loads(vestigium.run(src, json.dumps(info), json.dumps({"s": '["a","b"]'})))
        self.assertEqual(out["stdout"].strip(), '["b","a"]')

    def test_design_class(self):
        src = ("class Counter2:\n    def __init__(self, start):\n        self.n = start\n"
               "    def inc(self):\n        self.n += 1\n        return self.n\n")
        info = vestigium.detect(src)
        self.assertEqual(info["mode"], "design")
        out = json.loads(vestigium.run(src, json.dumps(info), json.dumps({"operations": '["Counter2","inc","inc"]', "arguments": "[[5],[],[]]"})))
        self.assertEqual(out["stdout"].strip(), "[null,6,7]")

    def test_tree_input_and_output(self):
        src = ("class Solution:\n    def invertTree(self, root: Optional[TreeNode]) -> Optional[TreeNode]:\n"
               "        if root:\n            root.left, root.right = self.invertTree(root.right), self.invertTree(root.left)\n"
               "        return root\n")
        info = vestigium.detect(src)
        out = json.loads(vestigium.run(src, json.dumps(info), json.dumps({"root": "[4,2,7,1,3,6,9]"})))
        self.assertIsNone(out["error"])
        self.assertEqual(out["stdout"].strip(), "[4,7,2,9,6,3,1]")


class AnalysisSpec(unittest.TestCase):
    def test_pointers_and_mid(self):
        src = ("def search(nums, target):\n    left, right = 0, len(nums) - 1\n    while left <= right:\n"
               "        mid = (left + right) // 2\n        if nums[mid] < target:\n            left = mid + 1\n"
               "        else:\n            right = mid - 1\n    return left\n")
        a = vestigium.analyze(src)
        self.assertIn("mid", a["indexVars"]["nums"])
        self.assertEqual(a["mids"], [{"mid": "mid", "lo": "left", "hi": "right"}])
        self.assertEqual(a["conds"]["5"]["text"], "nums[mid] < target")

    def test_dp_and_sort(self):
        dp = "dp = [0] * 5\nfor a in range(1, 5):\n    dp[a] = min(dp[a], dp[a - 1] + 1)\n"
        self.assertEqual(vestigium.analyze(dp)["dpLike"], ["dp"])
        srt = ("a = [3, 1, 2]\nfor i in range(3):\n    for j in range(2 - i):\n        if a[j] > a[j + 1]:\n"
               "            a[j], a[j + 1] = a[j + 1], a[j]\n")
        self.assertEqual(vestigium.analyze(srt)["sortLike"], ["a"])


if __name__ == "__main__":
    unittest.main()
