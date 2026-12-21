# Bloom Signal

A one-song rhythm game for the browser. Petals fly in from four directions; hit them on the beat and each hit plants a flower. When the song ends you get a garden that nobody else will grow quite the same way, and you can save it as an image.

**Play:** https://chkim9955.github.io/bloom-signal/
**Download (play offline, open `index.html`):** https://chkim9955.github.io/bloom-signal/bloom-signal.zip

## How to play

- **Chill** mode: notes on the beat only. Any key, or a tap anywhere, catches the next petal.
- **Bloom** mode: four directions. Arrow keys, WASD or IJKL, or tap the side of the screen the petal comes from.
- Timing: Perfect ±45 ms, Great ±90 ms, Good ±135 ms. Every 10 combo adds +10% score (up to ×2). Every 50 combo is a Full Bloom.
- Audio feels late or early? Use `[` and `]` on the title screen to shift the offset in 10 ms steps.
- `Esc` pauses. `S` on the results screen saves your garden as a PNG.

## How it was made (AI disclosure)

This game was made with generative AI tools, directed and submitted by its author:

| Part | Tool |
|---|---|
| Soundtrack "Bloom Signal" | Suno (Pro plan, commercial use) |
| Hit, miss and bloom sound effects | ElevenLabs Sound Effects |
| Voice lines ("Full bloom!", "Your garden is complete!", "Full combo!") | ElevenLabs Text to Speech |
| Game code, beat chart generation, visuals (all procedural canvas drawing) | Written with Claude (Anthropic) |

The note chart is generated from the song with beat tracking (librosa) and then fixed into `chart.js`, so every run of the same mode plays the same notes. All graphics are drawn in code; there are no image assets.

No libraries, no build step, no tracking. Plain HTML, Canvas 2D and Web Audio.

**Gameplay video:** https://chkim9955.github.io/bloom-signal/media/gameplay.mp4 (full autoplay run in Bloom mode, recorded from the game itself) · 30-second trailer: https://chkim9955.github.io/bloom-signal/media/trailer.mp4
