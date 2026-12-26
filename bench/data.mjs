// Workloads shaped like what TurboSerial is used for: small documents, a post with its votes, a feed,
// a table of records, a database index, numbers, text and pixels. Deterministic, no dependencies.
function rng(seed) { let s = seed; return () => { s = Math.imul(s ^ (s >>> 15), 1 | s); s ^= s + Math.imul(s ^ (s >>> 7), 61 | s); return ((s ^ (s >>> 14)) >>> 0) / 4294967296; }; }
const r = rng(20261226), int = (n) => Math.floor(r() * n);
const WORDS = "pixel art canvas brush palette sprite dither lumen forest castle river neon city dragon knight potion sword shadow light grid layer frame tile isometric retro arcade glow ember frost violet amber jade".split(" ");
const words = (n) => Array.from({ length: n }, () => WORDS[int(WORDS.length)]).join(" ");
const user = () => `${WORDS[int(WORDS.length)]}.${WORDS[int(WORDS.length)]}${int(100)}`;
const ulid = () => Array.from({ length: 26 }, () => "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[int(32)]).join("");
const iso = () => new Date(1.75e12 + int(3e10)).toISOString().slice(0, 19);
const image = () => `https://images.example.com/${ulid()}.png`;
const post = (votes) => ({
  id: 100000 + int(900000), author: user(), permlink: `${words(5).replace(/ /g, "-")}-${int(1e6)}`, category: "pixel-art", title: words(6),
  body: `# ${words(8)}\n\n![image](${image()})\n\n${words(120)} — fin…`,
  json_metadata: { app: "pixagram/2.0", format: "markdown", tags: [WORDS[int(30)], WORDS[int(30)], "pixel-art"], image: [image()] },
  created: iso(), last_update: iso(), depth: 0, children: int(40), net_rshares: int(1e12), abs_rshares: int(1e12), vote_rshares: int(1e12), total_vote_weight: int(1e9),
  pending_payout_value: `${(int(1e5) / 1000).toFixed(3)} PXS`, allow_replies: true, allow_votes: true, beneficiaries: [{ account: "pixagram", weight: 900 }],
  active_votes: Array.from({ length: votes }, () => ({ voter: user(), weight: int(10000), rshares: int(1e11), percent: int(10001), reputation: int(1e6) / 1e4, time: iso() })),
  replies: [], stats: { hide: false, gray: false, total_votes: votes, flag_weight: 0 },
});

// structuredClone: fresh flat strings, as they come out of a parser or a database, not the ropes built above.
export const data = structuredClone({
  "small document": { _id: ulid(), username: user(), email: `${user()}@example.com`, age: 34, premium: true, balance: 1284.75, tags: ["pixel", "nft", "artist"], prefs: { theme: "dark", lang: "fr", notifications: { push: true, email: false } }, lastLogin: 1766781283123 },
  "post with 40 votes": post(40),
  "feed of 20 posts": Array.from({ length: 20 }, () => post(12)),
  "1 000 records": Array.from({ length: 1000 }, (_, i) => ({ id: i, author: user(), permlink: words(3).replace(/ /g, "-"), votes: int(5000), payout: int(1e5) / 100, created: 1.76e12 + int(1e10), active: r() < 0.5, rank: int(100), score: r() * 100, type: i % 3 ? "post" : "comment" })),
  "index of 2 000 entries": { entries: Array.from({ length: 2000 }, (_, i) => [1.76e12 + i * 977, [ulid()]]), order: 32, size: 2000 },
  "10 000 integers": Array.from({ length: 10000 }, () => int(65536) - 32768),
  "10 000 doubles": Array.from({ length: 10000 }, () => r() * 1000),
  "60 kB of mixed text": Array.from({ length: 300 }, () => `${words(20)} été 日本語 😀 …`).join("\n"),
  "256 × 256 RGBA pixels": { width: 256, height: 256, pixels: Uint8Array.from({ length: 262144 }, () => int(256)) },
});
