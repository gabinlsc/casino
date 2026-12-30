import type { Config } from 'tailwindcss';

/**
 * La salle du casino, la nuit : murs de velours prune, tables en feutre bordées de bois, lampes de laiton, papier
 * crème pour tout ce qui se lit. Onest partout, comme dans le reste du quartier glsc.fr.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#16213F',
        paper: '#FBF5E8',
        sand: '#EEE1C3',
        velvet: '#2C1B2E',
        'velvet-deep': '#1C101E',
        plum: '#432A46',
        felt: '#17624A',
        'felt-dark': '#0F4735',
        wood: '#7A4425',
        brass: '#EFBE4F',
        brick: '#C23B28',
        // Résultats et avis : gagné, perdu, information.
        gain: '#BDE5CB',
        loss: '#F6C5B5',
        mist: '#D6DCF0',
      },
      fontFamily: {
        sans: ['Onest', 'system-ui', 'sans-serif'],
      },
      borderRadius: { md: '6px', lg: '6px', xl: '8px', '2xl': '10px' },
      keyframes: {
        // Carte distribuée : arrive du sabot (en haut à droite) et se pose.
        deal: {
          '0%': { transform: 'translate(60px, -40px) rotate(12deg)', opacity: '0' },
          '100%': { transform: 'translate(0, 0) rotate(0)', opacity: '1' },
        },
        toast: {
          '0%': { transform: 'translateY(-14px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        modal: {
          '0%': { transform: 'translateY(16px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
      animation: {
        deal: 'deal 0.3s ease-out both',
        toast: 'toast 0.2s ease-out',
        modal: 'modal 0.2s ease-out both',
      },
    },
  },
  plugins: [],
};

export default config;
