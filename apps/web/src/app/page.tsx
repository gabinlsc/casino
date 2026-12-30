import { GameGrid } from '@/components/GameGrid';
import { HomeHero } from '@/components/HomeHero';
import { Room } from '@/components/Room';

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 pb-6 sm:gap-16">
      <div className="grid items-center gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col gap-3 pt-4 lg:self-end lg:pt-10">
          <h1 className="text-[clamp(3rem,9vw,5.5rem)] !leading-[0.95] tracking-[-0.045em]">
            Casino
          </h1>
          <p className="max-w-[34ch] text-xl leading-snug">
            Seize jeux, des jetons virtuels qui n’ont aucune valeur, et rien à gagner en vrai.
          </p>
        </div>
        <Room className="mx-auto h-auto w-full max-w-md lg:row-span-2 lg:max-w-none lg:self-end" />
        <div className="lg:self-start">
          <HomeHero />
        </div>
      </div>
      <GameGrid />
    </main>
  );
}
