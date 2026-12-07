# SPEC: Vestigium DSA Visualizer, build doc v2

The build document as given, converted from the PDF to text (page footers removed). Where this repo departs from it, at the owner's request or because the spec was silent, see [DECISIONS.md](DECISIONS.md).

```text
Vestigium: watch your DSA solution run
Paste a Python solution and an input. A pointer walks down the code, the picture beside it
changes at every line, whatever the data structure or algorithm, and the run ends with the
answer appearing in a terminal.

What already exists
The idea has been done, so try these two before building:

    Python Tutor steps through code and draws variables and objects. It shows memory
    boxes, not algorithm pictures.
    TraceLit is closer. It takes LeetCode-style input, draws linked lists and trees, and
    labels pointers.

Build this anyway if you want these three things together:

 1. Your own plain-English version of the solution beside the code, lit up at the same time
 2. A "what changed" sentence on every step, so you never have to spot the difference
    yourself
 3. A finale that replays the whole run as one strip, then prints the answer in the terminal

Stack
    SvelteKit with TypeScript, exported as a static site
    Pyodide, which is Python running in the browser, inside a Web Worker
    CodeMirror 6 for the editor, SVG for drawings, d3-hierarchy for tree layout
    No backend, no database and no AI. Hosting is free and nobody's code runs on your
    server.

Screen
On desktop, there are three columns above a terminal. On a phone, the picture stays at
the top, with Code, Plain English and Terminal as tabs beneath it, and the playback
controls fixed to the bottom.

 Area             Shows

 Plain English    Your steps, each linked to one or more code lines

 Code             An arrow on the line that just ran and a faint outline
                  on the line coming next

 Area             Shows

 Picture          The data structures, the call stack and loose
                  variables

 What changed     One sentence, such as "left moved from 0 to 1"

 Terminal         Output printed up to this step

Controls are Run, Back, Next, Play, speed (0.25x to 4x), and a scrubber. Left and right
arrow keys step; space plays.

How a step works
Python's trace hook fires before a line runs. If you draw the state at that moment beside
that line, every picture is one line behind. This is the classic bug in tools like this.

So each step stores ran (the line that just finished) and next . The picture belongs to
ran . The tracer below does this and has been tested in Python 3.13 and in Pyodide 314.
Use it as static/tracer.py .

 import ast, io, sys
 from collections import deque

 FILE = "<solution>"

 class StepLimit(BaseException):
        pass

 def trace(source, max_steps=2000, max_items=200):
        steps, ids, keep = [], {}, []
        last_line = {}                             # frame -> line it ran most recently
        out = io.StringIO()

     def oid(o):                                   # stable id; keep the object alive so
 ids are never reused
            if id(o) not in ids:
                ids[id(o)] = f"o{len(ids)}"
                keep.append(o)
            return ids[id(o)]

        def enc(v, heap):
            if v is None or isinstance(v, (bool, int, str)):
                return {"v": v}
            if isinstance(v, float):
                return {"v": repr(v)}              # inf and nan are not valid JSON

        if callable(v) or isinstance(v, type(sys)):
            return None
        k = oid(v)
        if k in heap:
            return {"ref": k}
        node = heap[k] = {"type": type(v).__name__}     # register first so
cycles terminate
        if isinstance(v, (list, tuple, deque, set, frozenset)):
               node["items"] = [enc(x, heap) for x in list(v)[:max_items]]
               node["size"] = len(v)
        elif isinstance(v, dict):
            node["entries"] = [[enc(a, heap), enc(b, heap)] for a, b in
list(v.items())[:max_items]]
               node["size"] = len(v)
        elif getattr(type(v), "__module__", "") == "__main__" and hasattr(v,
"__dict__"):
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
                   names = {n: enc(v, heap) for n, v in f.f_locals.items() if
not n.startswith("__")}
                stack.append({"fn": f.f_code.co_name, "vars": {n: v for n, v
in names.items() if v}})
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
          exec(code, {"__name__": "__main__"})
      except StepLimit:
          error = "step_limit"
      except BaseException as e:
          error = f"{type(e).__name__}: {e}"
      finally:
          sys.settrace(None)
          sys.stdout = real
      return {"steps": steps, "error": error, "stdout": out.getvalue()}

The step limit stops ordinary endless loops. It cannot stop a loop containing a bare
except: , because that swallows the limit error. So the page must also kill the worker after
10 seconds of running and start a new one. Do not count Pyodide's first load in those 10
seconds. Show syntax errors on their line; compile raises them before tracing starts.

Running LeetCode code
    Accept a plain script, or a class Solution with one public method, or a design class
    such as LRU Cache with LeetCode's two lists of operations and arguments.
    For a Solution , show one input box per parameter, read from the method signature.
    Parse inputs with ast.literal_eval after turning null , true and false into
    Python values, without touching text inside quotes.
    If a parameter is typed TreeNode or ListNode , build it from a LeetCode-style list.
    Predefine both classes and the common typing names.
    Put helpers in a separate prelude compiled under a different filename, with __name__
    set to "__main__" . Run the prelude in the same globals before tracing. This keeps
    line numbers right and setup steps hidden.
    Trace the method call, then print its return value as the last terminal line. If the method
    returns None , print the first argument, because many problems edit it in place.

Choosing the picture
Checked in this order for each object. A small menu lets you override the choice.

 Data                                               Picture

 Object with left and right                         Binary tree, with left and right kept distinct
                                                    when one child is missing

 Object with next                                   Linked list in a row, with a curved arrow for a
                                                    cycle

 Object with children                               General tree, which covers family trees and
                                                    tries

 Dict whose values are all lists or sets, and       Graph, nodes placed in a fixed circle
 whose members are mostly keys

 List of equal-length lists                         Grid

 deque , or a list that only uses append and        Queue, or a vertical stack
 pop

 Other list, tuple or string being indexed          Row of boxes with indexes below

 Other dict or set                                  Two-column table, or chips

 Anything else                                      Name and value

Every DSA topic
The table above picks a picture from the data. This one adds what each topic needs, based
on how the code uses the data.

 Topic                        What you see                       How the app knows

 Two pointers, sliding        Labelled arrows, with the          Two index variables on one list
 window                       window shaded between them         or string

 Binary search                The discarded part fades out        mid is worked out from two
                                                                 other indexes

 Sorting                      Bars by height, with swaps and     One list compared with and
                              the finished part marked           written to itself

 Prefix sums                  Two lists lined up, with the       One list built from another
                              cells being added lit

 Hash maps and sets           Keys and values, with hit or        in , get or a key lookup
                              miss on each lookup

 Topic                       What you see                        How the app knows

 Stacks, queues,             Items entering and leaving the      append , pop , popleft
 monotonic stacks            correct end

 Heaps                       The same data as a tree and a       Any heapq call on the list
                             list, side by side

 Linked lists, LRU cache     Nodes and arrows, both              next and prev fields
                             directions if there is a prev

 Trees, BSTs, tries          The tree, with the visited path     left and right , or children
                             lit

 Recursion,                  A tree of calls that grows,         Calls and returns in the trace
 backtracking                returns values and marks dead
                             ends

 Dynamic programming         The table filling in, with arrows   A list or grid read and written
                             from the cells each answer          by one statement; a memo dict
                             used                                shows on the call tree

 Graphs, BFS, DFS,           Nodes coloured unseen,              Adjacency dict or list, or an
 topological sort            waiting or done, beside the         edge list
                             queue or stack

 Shortest paths,             Edge weights and the current        Neighbours stored with a
 spanning trees              best distances                      number

 Grids, flood fill, matrix   The grid, with the current cell     Two indexes on a list of lists
 problems                    and visited cells

 Union-find                  Groups as small trees that          A parent list or dict that
                             merge                               points into itself

 Intervals, greedy           Bars on a number line               A list of number pairs; offered,
                                                                 not assumed

 Segment and Fenwick         The list and the range each cell    Chosen from the menu
 trees                       covers

 Bit manipulation            Numbers as rows of 0s and 1s        & , | , ^ , ~ , << or >> in the
                                                                 code

 Maths                       Variables as a table that gains     No structure to draw
                             a row each loop

Three rules make this hold up:

 1. Never blank. If nothing matches, draw every object as a box with its fields and arrows
    between them. Any Python code gets a picture.
 2. Guess, then let the user fix it. Every picture has a "Show as" menu, and the choice is
    saved with the solution.
 3. Show several at once. Dijkstra needs the graph, the heap and the distances together.
    Order them by what changed most recently, with a pin to hold one in place.

Each picture type is its own plugin with two functions: matches(step, code) gives a
score from 0 to 1, and draw(step, previous) returns the picture. Adding a topic must
never mean editing the player.

To light up cells being read, find the index expressions on the line and work them out from
the state just before it ran. Allow only names, numbers, plus, minus, times, whole division
and nested indexing. Never call the user's functions to do this. Skip anything else.

Pointers. Parse the code once. If a variable is used as an index, as in nums[left] , draw
left as a labelled arrow under that box. Do the same for grid[r][c] . An index equal to
the length sits just past the end. A variable holding a tree or list node is drawn as a label on
that node.

Keep things still. Every box uses its object id and position as its key, so it glides instead of
redrawing. Compute node positions from the whole run, not one step, so a tree does not
jump around while it grows.

Recursion. Show the call stack as stacked cards with arguments. A finished call shows its
return value before it slides away.

What changed
Compare each step with the previous one and fill a template. Plain code, no AI.

    Variable: " left moved from 0 to 1" for pointers, " total is now 12" otherwise
    List: "swapped positions 2 and 5", "added 7 to the end of stack ", "position 0 changed
    from 3 to 9"
    Dict: " seen now remembers 7 at index 1"
    Condition: " nums[mid] < target was true, so it goes inside", worked out from the
    next line
    Call and return: "calling dfs on node 3", " dfs gave back 2"
    Nothing visible: "nothing changed here"

Colour only what changed: amber for changed, blue for read, green for returned. Always
pair colour with a label or icon.

Plain-English panel
Write one step per line. Select a step, then tap code lines to link them. During playback
the linked step lights up with the code. Offer a "Plain English first" mode that hides the
code editor until at least three steps are written.

The finale
When playback reaches the end, pause briefly. Then shrink every meaningful step into a
filmstrip, up to 24 frames, choosing the ones with the biggest changes. Slide the terminal
up and type the output out. Tapping a frame jumps back to that step. Respect the
reduced-motion setting by showing the final state at once.

Saving
Save solutions, inputs and plain-English steps in IndexedDB. A Share button packs them
into the URL after the # , compressed. Ship one example for every row of the topic table.

Design
Dark ink-blue background, warm white text, amber for the moving pointer. Use a good
monospace for code and a friendly rounded sans for explanations. The picture is the
biggest thing on screen. Movement lasts about 350 ms at normal speed.

Build order
 1. Worker, tracer, code pointer, terminal, and the never-blank picture for any object
 2. The plugin system, then arrays, strings, pointers, windows, sorting and what-changed
    sentences
 3. LeetCode input handling, hash maps, stacks, queues, linked lists and trees
 4. Call tree for recursion and backtracking, then heaps, tries and grids
 5. Graphs, shortest paths, union-find and dynamic programming
 6. Intervals, bits, segment and Fenwick trees, maths
 7. Plain-English panel, saving and sharing
 8. Finale, phone layout and examples

Step 2 is already useful. Start using it there.

Tests
    nums=[3,1,2] then nums[0]=9 : the step whose ran is 2 shows [9, 1, 2]

    while True: i += 1 ends with step_limit and still plays the steps it recorded
    An endless loop with a bare except: is killed and the next run works
    Recursive factorial of 4 reaches a stack depth of 5, counting the main script
    A linked list with a cycle does not hang
    [1,null,2,3] builds node 1 with right child 2, whose left child is 3
    A list containing float('inf') becomes valid JSON
    x=[1] then x[5] marks line 2 and shows the IndexError

Topic coverage:

    Every example in the topic table runs and picks the expected picture, or lists it under
    "Show as" where the table says it is chosen
    heapq.heappush on a list shows the tree and the list with the same values
    Coin Change lights the earlier cells used for each new cell
    Subsets of [1,2,3] draws 8 results in the call tree
    Dijkstra shows the graph, heap and distances together
    A made-up class with odd field names still gets boxes and arrows

Acceptance checks
    Paste one of your own solutions from ten different topics, unchanged, and all ten play
    Binary Search shows left , mid and right moving under the array
    Pause anywhere and the picture matches the highlighted line
    Step back ten times and the state is exactly what it was
    Invert Binary Tree: nodes swap sides smoothly
    It is comfortable to use one-handed on your phone
    A shared link opens the same solution on another device

Not in version 1
Other languages, accounts, AI explanations, third-party packages, a database of
LeetCode problems. A terminal command that opens a local file in the player, vestigium
solution.py , is the first thing to add next.

Understand this part
Read tracer.py . Be able to explain why the hook fires before the line and what goes
wrong if you ignore that.

Kickoff prompt for your coding agent
Save this page as SPEC.md in an empty repo, then paste:

 Read SPEC.md fully before writing any code. Build version 1 in the build
 order given.
 Use the tracer in SPEC.md as written. Do not rewrite it unless a listed test
 fails.
 Run the project after each step and fix errors before moving on.
 Write the listed tests and never weaken one to make it pass.
 Use current stable library versions and check their docs.
 Add nothing from "Not in version 1". If the spec is silent, choose the
 simplest option and
 record it in DECISIONS.md.
 When finished, list which acceptance checks pass, how you tested them, and
 what is untested.


```
