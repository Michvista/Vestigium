# Vestigium for VS Code

**Watch your LeetCode solution run, in Python or TypeScript.** Open a `.py` or `.ts` file and press **Ctrl+Alt+V** (⌘⌥V on Mac). A player opens beside your code:

- An arrow walks down **your editor** line by line, with a dashed outline on the line coming next.
- The picture shows your data: arrays with moving pointers, hash maps, stacks, queues, linked lists, trees, heaps, graphs, grids, DP tables, intervals, and call trees for recursion and backtracking.
- One sentence says what changed at each step, e.g. *left moved from 0 to 3*.
- The run ends with a replay strip and the answer printed in the terminal.

Python (Pyodide) and TypeScript both run inside the extension. You don't need Python or Node installed, and nothing is sent anywhere.

## Use

1. Open a `.py` file holding a LeetCode `class Solution:`, or a `.ts` file holding LeetCode's TypeScript `function twoSum(...)`. Design classes like `LRUCache` and plain scripts work too.
2. Start the player in any of these ways:
   - press **Ctrl+Alt+V**;
   - click the ▶ button at the top right of the editor;
   - right-click and choose **Vestigium: Visualize this file**.
3. Type the inputs LeetCode-style in the **Input** boxes, e.g. `[2,7,11,15]` and `9`, or `[3,9,20,null,null,15,7]`, then press **Run**.
4. **Save the file** (Ctrl+S) and it plays again. Inputs, plain-English steps and "Show as" choices are remembered for each file.

**Keys in the player:** ← → step, Space play/pause, Ctrl+Enter run. The speed menu goes from 0.25× to 4×.

**Plain English tab:** write the steps of your idea in your own words and link each to code lines; they light up as those lines run.

**Open ▾ → Examples:** one worked example for every topic. **← Back to your file** returns to your code.

## Limits
- Runs stop after 2,000 steps, and code running longer than 10 seconds is stopped.
- Python has its standard library (no numpy and so on), as on LeetCode. TypeScript has LeetCode's `ListNode`, `TreeNode`, `MinPriorityQueue`, `MaxPriorityQueue`, `PriorityQueue` and `Queue`.
- Code inside `async` functions and generators runs but isn't stepped through.
