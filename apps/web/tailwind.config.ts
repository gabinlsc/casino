import type { Config } from 'tailwindcss';

/**
 * Design system « glsc.fr » (le même que CONQUEST) : néo-brutalisme joyeux. Fond crème pointillé, contours noirs
 * épais, ombres dures décalées, pastels vifs ; titres en Fredoka, texte en Space Grotesk. Plus le vert du tapis.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: '#FFFDF0',
        ink: '#111111',
        banana: '#FFD84D',
        mint: '#7BE0AD',
        coral: '#FF9478',
        sky: '#8FD3FF',
        peach: '#FFC9A8',
        lilac: '#C3A6FF',
        felt: '#2E9E6A',
        'felt-dark': '#1F7A50',
      },
      fontFamily: {
        display: ['Fredoka', 'system-ui', 'sans-serif'],
        sans: ['Space Grotesk', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        'pop-sm': '2px 2px 0 #000',
        pop: '4px 4px 0 #000',
        'pop-lg': '6px 6px 0 #000',
      },
      borderWidth: { 3: '3px' },
      keyframes: {
        // Carte distribuée : arrive du sabot (en haut à droite) et se pose.
        deal: {
          '0%': { transform: 'translate(60px, -40px) rotate(12deg)', opacity: '0' },
          '100%': { transform: 'translate(0, 0) rotate(0)', opacity: '1' },
        },
        toast: {
          '0%': { transform: 'translateY(-16px) rotate(-3deg) scale(0.9)', opacity: '0' },
          '60%': { transform: 'translateY(2px) rotate(1deg) scale(1.03)', opacity: '1' },
          '100%': { transform: 'translateY(0) rotate(0) scale(1)', opacity: '1' },
        },
        pop: {
          '0%': { transform: 'scale(0.4) rotate(-12deg)', opacity: '0' },
          '70%': { transform: 'scale(1.12) rotate(3deg)', opacity: '1' },
          '100%': { transform: 'scale(1) rotate(-3deg)', opacity: '1' },
        },
        // Fenêtres : même rebond, mais elles se posent droites (lisibilité).
        modal: {
          '0%': { transform: 'translateY(12px) scale(0.94) rotate(-2deg)', opacity: '0' },
          '70%': { transform: 'translateY(0) scale(1.02) rotate(0.5deg)', opacity: '1' },
          '100%': { transform: 'translateY(0) scale(1) rotate(0)', opacity: '1' },
        },
      },
      animation: {
        deal: 'deal 0.3s ease-out both',
        toast: 'toast 0.35s ease-out',
        pop: 'pop 0.45s ease-out both',
        modal: 'modal 0.28s ease-out both',
      },
    },
  },
  plugins: [],
};

export default config;
