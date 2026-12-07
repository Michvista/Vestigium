class Solution:
    def runningRangeSum(self, nums: List[int], left: int, right: int) -> int:
        prefix = [0] * (len(nums) + 1)
        for i in range(len(nums)):
            prefix[i + 1] = prefix[i] + nums[i]
        return prefix[right + 1] - prefix[left]
