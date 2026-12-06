export const MIN_CHOICE_OPTIONS = 2;

export const CHOICE_OPTIONS_TOO_FEW =
  '선택지는 내용을 채운 것이 2개 이상 필요해요. 빈 칸은 저장할 때 빠집니다.';

/** 앞뒤 공백을 지우고 빈 선택지를 빼서, 저장할 선택지만 남긴다. */
export function finalizeChoiceOptions(options: string[]): string[] {
  return options.map((option) => option.trim()).filter((option) => option.length > 0);
}
