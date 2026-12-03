/**
 * Retour au joueur EXACT du vidéo poker Jacks or Better 9/6 avec la stratégie optimale.
 * Usage : npx tsx scripts/video-poker-rtp.ts   →   0,9954390436979867 (≈ 7 s)
 */
import { vpOptimalRtp } from '../src/games/video-poker-rtp';

const t = Date.now();
console.log(JSON.stringify({ ...vpOptimalRtp(), ms: Date.now() - t }));
