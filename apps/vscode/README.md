# Vestigium for VS Code

**Watch your LeetCode solution run, in Python, TypeScript or Kotlin.** Open a `.py`, `.ts` or `.kt` file and press **Ctrl+Alt+V** (⌘⌥V on Mac). A player opens beside your code:

- An arrow walks down **your editor** line by line, with a dashed outline on the line coming next.
- The picture shows your data: arrays with moving pointers, hash maps, stacks, queues, linked lists, trees, heaps, graphs, grids, DP tables, intervals, and call trees for recursion and backtracking.
- One sentence says what changed at each step, e.g. *left moved from 0 to 3*.
- The run ends with a replay strip and the answer printed in the terminal.

Python (Pyodide) and TypeScript both run inside the extension. You don't need Python or Node installed, and your code never leaves your computer.

**Usage counts:** to know roughly how many people use it, the extension adds 1 to a few anonymous public counters: once when you first open the player, once a month while you use it, and once per language the first time you play it. No code, file names or IDs are sent. It is off whenever VS Code's telemetry is off, and the **Vestigium: Usage Counts** setting (`vestigium.usageCounts`) turns it off on its own.

**Kotlin** needs a Java JDK 17 or newer on your computer (for example Temurin from adoptium.net, or `brew install openjdk@21`). The extension finds it through the **Vestigium: Java Home** setting, `JAVA_HOME`, or `java` on your PATH. The first Kotlin run downloads the Kotlin 2.5 compiler from Maven Central (about 65 MB, checked against its checksums, only once) and starts it, which takes a few seconds; after that a run takes about a second.

## Use

1. Open a `.py` file holding a LeetCode `class Solution:`, a `.ts` file holding LeetCode's TypeScript `function twoSum(...)`, or a `.kt` file holding a Kotlin `class Solution`. Design classes like `LRUCache` and plain scripts (Kotlin: `fun main()`) work too.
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
- Kotlin has LeetCode's `ListNode` and `TreeNode` (unless your file defines its own), and `PriorityQueue`, `TreeMap`, `TreeSet`, `LinkedList` and `kotlin.math` without imports, as on LeetCode.
- Kotlin runs stop after 8 seconds: it runs under the Java debugger, which is slower than running normally.
- TypeScript code inside `async` functions and generators runs but isn't stepped through. In Kotlin, the inside of library functions (`sortedBy`, `forEach`) isn't stepped through, but the lambdas you pass them are.
