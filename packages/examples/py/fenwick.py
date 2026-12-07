nums = [3, 2, -1, 6, 5, 4, -3]
n = len(nums)
tree = [0] * (n + 1)

def update(i, delta):
    i += 1
    while i <= n:
        tree[i] += delta
        i += i & -i

def prefix_sum(i):
    i += 1
    total = 0
    while i > 0:
        total += tree[i]
        i -= i & -i
    return total

for idx, value in enumerate(nums):
    update(idx, value)
print(prefix_sum(4))
