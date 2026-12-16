export interface StudioSample {
  id: string;
  title: string;
  subtitle: string;
  src: string;
  filename: string;
  accentBg: string;
}

export const STUDIO_SAMPLES: readonly StudioSample[] = [
  {
    id: 'ceramic-vase',
    title: 'Stoneware Vase',
    subtitle: 'Product · Enclosed handles',
    src: '/src/assets/images/sample_ceramic_vase_1797447100224.jpg',
    filename: 'stoneware-vase.jpg',
    accentBg: '#FBEBDA',
  },
  {
    id: 'studio-sneaker',
    title: 'Suede Sneaker',
    subtitle: 'Footwear · Pastel sweep',
    src: '/src/assets/images/sample_studio_sneaker_1797447102234.jpg',
    filename: 'suede-sneaker.jpg',
    accentBg: '#F8BED7',
  },
  {
    id: 'editorial-portrait',
    title: 'Profile Portrait',
    subtitle: 'Editorial · Studio gray',
    src: '/src/assets/images/sample_editorial_portrait_1797447101663.jpg',
    filename: 'profile-portrait.jpg',
    accentBg: '#C092AD',
  },
] as const;
