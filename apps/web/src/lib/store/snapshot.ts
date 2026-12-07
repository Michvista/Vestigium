/** What a solution is, wherever it is stored: IndexedDB, the API, or a link. */
export interface PlainStep {
	text: string;
	lines: number[];
}

export interface Snapshot {
	title: string;
	code: string;
	inputs: Record<string, string>;
	steps: PlainStep[];
	/** "Show as" choices, by subject key. */
	prefs: Record<string, string>;
	plainFirst: boolean;
	/** The language of `code`; Python when missing. */
	lang?: Lang;
}

export type Lang = 'python' | 'typescript' | 'kotlin';

export const blankSnapshot = (): Snapshot => ({
	title: 'Untitled solution',
	code: STARTER,
	inputs: { nums: '[-1,0,3,5,9,12]', target: '9' },
	steps: [],
	prefs: {},
	plainFirst: false
});

const STARTER = `class Solution:
    def search(self, nums: List[int], target: int) -> int:
        left, right = 0, len(nums) - 1
        while left <= right:
            mid = (left + right) // 2
            if nums[mid] == target:
                return mid
            if nums[mid] < target:
                left = mid + 1
            else:
                right = mid - 1
        return -1
`;
