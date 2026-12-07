class Solution {
    fun twoSum(nums: IntArray, target: Int): IntArray {
        val seen = HashMap<Int, Int>()
        for (i in nums.indices) {
            val need = target - nums[i]
            if (need in seen) return intArrayOf(seen[need]!!, i)
            seen[nums[i]] = i
        }
        return intArrayOf()
    }
}
