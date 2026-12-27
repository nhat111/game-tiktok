/** Tên do người lạ gõ vào sẽ hiện trên màn hình live, nên kiểm tra ở server trước khi nhận. */

// Có dấu thì rõ nghĩa. Không dấu thì "lon", "cac", "buoi" là từ thường nên không chặn.
const MARKED = ["địt", "lồn", "cặc", "buồi"];
const MARKED_WORDS = ["đụ", "đĩ", "đéo"];
const ANYWHERE = [
  "ditme",
  "ditcon",
  "fuck",
  "nigger",
  "nigga",
  "faggot",
  "bitch",
  "cunt",
  "whore",
  "pussy",
  "hitler",
];
const WORDS = [
  ...["dit", "dm", "dcm", "dkm", "dmm", "vcl", "vkl", "clm", "cmm"],
  ...["duma", "dume", "dumemay"],
  ...["dick", "cock", "slut", "fag", "rape", "kike", "chink", "spic"],
  ...["retard", "nazi", "porn", "sex"],
];
const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
};
// Gõ kéo dài như "fuuuck" vẫn khớp, còn "Niger" thì không khớp với từ có hai chữ g.
const stretched = (word: string) => [...word].map((c) => `${c}+`).join("");
const anywhere = (words: string[]) =>
  new RegExp(words.map(stretched).join("|"));
const whole = (words: string[]) =>
  new RegExp(`^(?:${words.map(stretched).join("|")})$`);

const markedAnywhere = anywhere(MARKED),
  markedWhole = whole(MARKED_WORDS),
  plainAnywhere = anywhere(ANYWHERE),
  plainWhole = whole(WORDS);

const unmark = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

function isRude(name: string) {
  const lower = name.toLowerCase();
  const plain = unmark(lower).replace(/[0-9]/g, (d) => LEET[d] ?? "");
  const split = (text: string) => {
    const words = text.split(/[^\p{L}]+/u).filter(Boolean);
    return [...words, words.join("")]; // cả khi viết rời từng chữ
  };
  const marked = split(lower),
    folded = split(plain);
  return (
    markedAnywhere.test(marked.at(-1)!) ||
    marked.some((word) => markedWhole.test(word)) ||
    plainAnywhere.test(folded.at(-1)!) ||
    folded.some((word) => plainWhole.test(word))
  );
}

/** Hai tên chỉ khác dấu, hoa thường hay dấu cách thì coi là một, để không ai giả làm người khác. */
export const sameNameKey = (name: string) =>
  unmark(name.toLowerCase()).replace(/[^\p{L}\p{N}]/gu, "");

export function checkName(input: string): { name: string } | { error: string } {
  // NFKC đổi chữ kiểu 𝓚𝓪𝓷𝓰 về chữ thường, để bộ lọc đọc được.
  const name = input.normalize("NFKC").replace(/\s+/g, " ").trim();
  const length = [...name].length;
  if (length < 2 || length > 16) return { error: "Tên dài từ 2 đến 16 ký tự." };
  if (
    !/^[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}0-9 ._-]+$/u.test(
      name,
    ) ||
    /\p{Default_Ignorable_Code_Point}/u.test(name) ||
    !sameNameKey(name)
  )
    return { error: "Tên chỉ gồm chữ, số, dấu cách và các dấu . _ -" };
  if (isRude(name)) return { error: "Tên này không dùng được, thử tên khác." };
  return { name };
}
