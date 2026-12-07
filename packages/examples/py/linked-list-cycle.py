class ListNode:
    def __init__(self, val):
        self.val = val
        self.next = None

nodes = [ListNode(v) for v in [3, 2, 0, -4]]
for a, b in zip(nodes, nodes[1:]):
    a.next = b
nodes[-1].next = nodes[1]
head = nodes[0]
del nodes, a, b

slow = fast = head
has_cycle = False
while fast and fast.next:
    slow = slow.next
    fast = fast.next.next
    if slow is fast:
        has_cycle = True
        break
print(has_cycle)
