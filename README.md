# Pusoy Dos Online Prototype

Simple 4-player online Pusoy Dos (Filipino Big Two) using Node.js + Socket.IO.

**Rules implemented (common Philippine variant):**
- 4 players, 13 cards each
- Ranks: 3 (low) → 2 (high)
- Suits: ♣ < ♠ < ♥ < ♦
- First play must include the 3♣
- Combinations: Single, Pair, Triple, or 5-card hands (Straight < Flush < Full House < Four-of-a-kind < Straight Flush)
- Play higher of the same size, or Pass
- When everyone else passes, the last player leads again
- First to empty their hand wins

## Deploy on Render

1. Connect this repo to Render.
2. Build Command: `npm install`
3. Start Command: `npm start`
4. Share the generated URL with friends.

**How to play:**
Everyone opens the same URL, enters the same Room Code, and plays.
