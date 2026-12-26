/**
 * Catálogo Territorial Oficial de Angola (Lei n.º 14/24 — Divisão Político-Administrativa),
 * com detalhe completo dos 27 Municípios da Província de Malanje e dos Bairros/Zonas do
 * Município do Quêssua.
 */

export interface AngolaProvinceInfo {
  name: string;
  capital: string;
  region: 'Norte' | 'Centro' | 'Sul' | 'Leste';
}

export interface MunicipalityOption {
  name: string;
  province: string;
  tag?: string;
  featured?: boolean;
}

export interface BairroOption {
  name: string;
  municipality: string;
  zone: 'Sede e Centro' | 'Carreira de Tiro e Expansão' | 'Bairros Históricos e Zonas' | 'Localidades e Comunas';
  comuna?: string;
  featured?: boolean;
}

export const ANGOLA_PROVINCIAS_LIST: AngolaProvinceInfo[] = [
  { name: 'Malanje', capital: 'Malanje', region: 'Norte' },
  { name: 'Bengo', capital: 'Caxito', region: 'Norte' },
  { name: 'Benguela', capital: 'Benguela', region: 'Centro' },
  { name: 'Bié', capital: 'Cuíto', region: 'Centro' },
  { name: 'Cabinda', capital: 'Cabinda', region: 'Norte' },
  { name: 'Cuando', capital: 'Mavinga', region: 'Sul' },
  { name: 'Cubango', capital: 'Menongue', region: 'Sul' },
  { name: 'Cuanza Norte', capital: "N'dalatando", region: 'Norte' },
  { name: 'Cuanza Sul', capital: 'Sumbe', region: 'Centro' },
  { name: 'Cunene', capital: 'Ondjiva', region: 'Sul' },
  { name: 'Huambo', capital: 'Huambo', region: 'Centro' },
  { name: 'Huíla', capital: 'Lubango', region: 'Sul' },
  { name: 'Icolo e Bengo', capital: 'Catete', region: 'Norte' },
  { name: 'Luanda', capital: 'Luanda', region: 'Norte' },
  { name: 'Lunda Norte', capital: 'Dundo', region: 'Leste' },
  { name: 'Lunda Sul', capital: 'Saurimo', region: 'Leste' },
  { name: 'Moxico', capital: 'Luena', region: 'Leste' },
  { name: 'Moxico Leste', capital: 'Cazombo', region: 'Leste' },
  { name: 'Namibe', capital: 'Moçâmedes', region: 'Sul' },
  { name: 'Uíge', capital: 'Uíge', region: 'Norte' },
  { name: 'Zaire', capital: 'Mbanza Kongo', region: 'Norte' },
];

export const ANGOLA_PROVINCIAS_NAMES: string[] = [
  'Bengo',
  'Benguela',
  'Bié',
  'Cabinda',
  'Cuando',
  'Cubango',
  'Cuanza Norte',
  'Cuanza Sul',
  'Cunene',
  'Huambo',
  'Huíla',
  'Icolo e Bengo',
  'Luanda',
  'Lunda Norte',
  'Lunda Sul',
  'Malanje',
  'Moxico',
  'Moxico Leste',
  'Namibe',
  'Uíge',
  'Zaire',
];

/**
 * 27 Municípios oficiais da Província de Malanje (NDPA · Lei n.º 14/24)
 */
export const MALANJE_MUNICIPIOS: MunicipalityOption[] = [
  { name: 'Quêssua', province: 'Malanje', tag: 'Sede da Rede Municipal', featured: true },
  { name: 'Malanje', province: 'Malanje', tag: 'Capital Provincial', featured: true },
  { name: 'Cacuso', province: 'Malanje', tag: 'Município de Malanje', featured: true },
  { name: 'Calandula', province: 'Malanje', tag: 'Município de Malanje', featured: true },
  { name: 'Angola-Luíje', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Bange-Angola', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Caculama', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Cahombo', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Cambo Suinginge', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Cambundi Catembo', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Cangandala', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Capunda', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Cateco Cangola', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Cuale', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Cunda-Dia-Baze', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Kiwaba Nzoji', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Luquembo', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Marimba', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Massango', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Milando', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Mucari', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Pungo-Andongo', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Quela', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Quihuhu', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Quirima', province: 'Malanje', tag: 'Município de Malanje' },
  { name: 'Quitapa', province: 'Malanje', tag: 'Novo Município (NDPA)' },
  { name: 'Xandel', province: 'Malanje', tag: 'Novo Município (NDPA)' },
];

export const MUNICIPIOS_POR_PROVINCIA: Record<string, string[]> = {
  Malanje: MALANJE_MUNICIPIOS.map((m) => m.name),
  Bengo: ['Dande', 'Ambriz', 'Bula Atumba', 'Dembos', 'Nambuangongo', 'Pango Aluquém'],
  Benguela: ['Benguela', 'Lobito', 'Baía Farta', 'Balombo', 'Bocoio', 'Caimbambo', 'Chongorói', 'Cubal', 'Ganda', 'Catumbela'],
  Bié: ['Cuíto', 'Andulo', 'Camacupa', 'Catabola', 'Chinguar', 'Chitembo', 'Cuemba', 'Cunhinga', 'Nharea'],
  Cabinda: ['Cabinda', 'Belize', 'Buco-Zau', 'Cacongo'],
  Cuando: ['Mavinga', 'Dirico', 'Rivungo'],
  Cubango: ['Menongue', 'Calai', 'Cuangar', 'Cuchi', 'Cuito Cuanavale', 'Nancova'],
  'Cuanza Norte': ['Cazengo', 'Ambaca', 'Banga', 'Bolongongo', 'Cambambe', 'Golungo Alto', 'Gonguembo', 'Lucala', 'Quiculungo', 'Samba Cajú'],
  'Cuanza Sul': ['Sumbe', 'Amboim', 'Cassongue', 'Cela', 'Conda', 'Ebo', 'Libolo', 'Mussende', 'Porto Amboim', 'Quibala', 'Quilenda', 'Seles'],
  Cunene: ['Cuanhama', 'Cahama', 'Curoca', 'Cuvelai', 'Namacunde', 'Ombadja'],
  Huambo: ['Huambo', 'Bailundo', 'Caála', 'Catchiungo', 'Chicala Choloanga', 'Chinjenje', 'Ecunha', 'Londuimbali', 'Longonjo', 'Mungo', 'Ucuma'],
  Huíla: ['Lubango', 'Caconda', 'Cacula', 'Caluquembe', 'Chiange', 'Chibia', 'Chicomba', 'Chipindo', 'Cuvango', 'Humpata', 'Jamba', 'Matala', 'Quilengues', 'Quipungo'],
  'Icolo e Bengo': ['Catete', 'Bom Jesus', 'Cabo Ledo', 'Calumbo', 'Muxima', 'Quissama', 'Sequele'],
  Luanda: ['Luanda', 'Belas', 'Cacuaco', 'Cazenga', 'Kilamba Kiaxi', 'Maianga', 'Rangel', 'Samba', 'Sambizanga', 'Talatona', 'Viana', 'Ingombota'],
  'Lunda Norte': ['Chitato', 'Cambulo', 'Capenda-Camulemba', 'Caungula', 'Cuango', 'Cuílo', 'Lubalo', 'Lucapa', 'Xá-Muteba'],
  'Lunda Sul': ['Saurimo', 'Cacolo', 'Dala', 'Muconda'],
  Moxico: ['Moxico (Luena)', 'Alto Zambeze', 'Bundas', 'Camanongue', 'Léua', 'Luchazes', 'Lumeje'],
  'Moxico Leste': ['Cazombo', 'Caianda', 'Lago Dilolo', 'Lóvua', 'Luacano', 'Luau', 'Macondo'],
  Namibe: ['Moçâmedes', 'Bibala', 'Camucuio', 'Tômbwa', 'Virei'],
  Uíge: ['Uíge', 'Alto Cauale', 'Ambuíla', 'Bembe', 'Buengas', 'Bungo', 'Damba', 'Milunga', 'Mucaba', 'Negage', 'Puri', 'Quimbele', 'Quitexe', 'Sanza Pombo', 'Songo', 'Zombo'],
  Zaire: ['Mbanza Kongo', 'Cuimba', 'Nóqui', 'Nzeto', 'Soyo', 'Tomboco'],
};

/**
 * Bairros e Zonas Oficiais do Município do Quêssua (Malanje)
 */
export const BAIRROS_QUESSUA: BairroOption[] = [
  { name: 'Quêssua Sede (Bairro Central)', municipality: 'Quêssua', zone: 'Sede e Centro', comuna: 'Quêssua Sede', featured: true },
  { name: 'Quêssua-Vila (Missão do Quêssua)', municipality: 'Quêssua', zone: 'Sede e Centro', comuna: 'Quêssua Sede', featured: true },
  { name: 'Bairro da Missão', municipality: 'Quêssua', zone: 'Sede e Centro', comuna: 'Quêssua Sede' },
  { name: 'Ambeque', municipality: 'Quêssua', zone: 'Sede e Centro', comuna: 'Quêssua Sede' },

  { name: 'Carreira de Tiro', municipality: 'Quêssua', zone: 'Carreira de Tiro e Expansão', comuna: 'Quêssua Sede', featured: true },
  { name: 'Carreira de Tiro · Zona N.º 3', municipality: 'Quêssua', zone: 'Carreira de Tiro e Expansão', comuna: 'Quêssua Sede' },
  { name: 'Carreira de Tiro · Zona N.º 6', municipality: 'Quêssua', zone: 'Carreira de Tiro e Expansão', comuna: 'Quêssua Sede' },
  { name: 'Carreira de Tiro · Zona N.º 7', municipality: 'Quêssua', zone: 'Carreira de Tiro e Expansão', comuna: 'Quêssua Sede' },
  { name: 'Centralidade Norte', municipality: 'Quêssua', zone: 'Carreira de Tiro e Expansão', comuna: 'Quêssua Sede', featured: true },
  { name: 'Complexo Habitacional 500 Casas', municipality: 'Quêssua', zone: 'Carreira de Tiro e Expansão', comuna: 'Quêssua Sede' },

  { name: 'Vila Matilde', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede', featured: true },
  { name: 'Quizanga', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quizenga', featured: true },
  { name: 'Quizanga · Zona 6', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quizenga' },
  { name: 'Quizanga · Zona 11', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quizenga' },
  { name: 'Catepa', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede', featured: true },
  { name: 'Catepa · Zona N.º 8', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Catepa · Zona N.º 9', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Alto Guiné', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Cassembele', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Caezo', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Cazeta (Caxeta)', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Camatondo', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },
  { name: 'Ritondo', municipality: 'Quêssua', zone: 'Bairros Históricos e Zonas', comuna: 'Quêssua Sede' },

  { name: 'Quissol', municipality: 'Quêssua', zone: 'Localidades e Comunas', comuna: 'Quissol' },
  { name: 'Quiriri 1', municipality: 'Quêssua', zone: 'Localidades e Comunas', comuna: 'Quêssua Sede' },
  { name: 'Quiriri 2', municipality: 'Quêssua', zone: 'Localidades e Comunas', comuna: 'Quêssua Sede' },
  { name: 'Pimão', municipality: 'Quêssua', zone: 'Localidades e Comunas', comuna: 'Quêssua Sede' },
  { name: 'Cambaxi', municipality: 'Quêssua', zone: 'Localidades e Comunas', comuna: 'Cambaxi' },
  { name: 'Cota', municipality: 'Quêssua', zone: 'Localidades e Comunas', comuna: 'Cota' },
];

export const BAIRROS_QUESSUA_NAMES: string[] = BAIRROS_QUESSUA.map((b) => b.name);

const BAIRROS_MALANJE_SEDE: BairroOption[] = [
  { name: 'Centro da Cidade (Malanje)', municipality: 'Malanje', zone: 'Sede e Centro', featured: true },
  { name: 'Bairro Azul e Branca', municipality: 'Malanje', zone: 'Sede e Centro', featured: true },
  { name: 'Maxinde', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas', featured: true },
  { name: 'Cangambo', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas', featured: true },
  { name: 'Ritondo', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas' },
  { name: 'Catepa', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas' },
  { name: 'Vila Matilde', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas' },
  { name: 'Bairro da Voanvala', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas' },
  { name: 'Bairro Popular', municipality: 'Malanje', zone: 'Bairros Históricos e Zonas' },
  { name: 'Campo de Aviação', municipality: 'Malanje', zone: 'Carreira de Tiro e Expansão' },
  { name: 'Lombe', municipality: 'Malanje', zone: 'Localidades e Comunas' },
  { name: 'Cambaxe', municipality: 'Malanje', zone: 'Localidades e Comunas' },
];

export function normalizeGeoText(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeProvinceName(raw?: string): string {
  const clean = normalizeGeoText(raw);
  if (!clean) return 'Malanje';
  const exact = ANGOLA_PROVINCIAS_LIST.find((p) => normalizeGeoText(p.name) === clean);
  if (exact) return exact.name;
  if (clean.includes('kwando') || clean === 'cuando cubango') return 'Cubango';
  if (clean === 'kwanza norte') return 'Cuanza Norte';
  if (clean === 'kwanza sul') return 'Cuanza Sul';
  if (clean === 'malange') return 'Malanje';
  return String(raw || '').trim();
}

export function normalizeMunicipioName(raw?: string, province?: string): string {
  const clean = normalizeGeoText(raw);
  if (!clean) return province === 'Malanje' || !province ? 'Quêssua' : '';
  if (clean === 'quessua' || clean === 'quessua (malanje)' || clean === 'sede quessua') {
    return 'Quêssua';
  }
  if (clean === 'caombo') return 'Cahombo';
  if (clean === 'cunda dia baze' || clean === 'kunda dya baze') return 'Cunda-Dia-Baze';
  if (clean === 'cuaba anzoji' || clean === 'kiwaba nzoji') return 'Kiwaba Nzoji';
  if (clean === 'ngola luiji' || clean === 'angola luije') return 'Angola-Luíje';
  if (clean === 'muquixe') return 'Mucari';
  const targetProv = normalizeProvinceName(province);
  const provList = MUNICIPIOS_POR_PROVINCIA[targetProv] || [];
  const exact = provList.find((m) => normalizeGeoText(m) === clean);
  if (exact) return exact;
  const anyMalanje = MALANJE_MUNICIPIOS.find((m) => normalizeGeoText(m.name) === clean);
  if (anyMalanje) return anyMalanje.name;
  return String(raw || '').trim();
}

export function getMunicipalityOptionsForProvince(province?: string): MunicipalityOption[] {
  const normProv = normalizeProvinceName(province || 'Malanje');
  if (normProv === 'Malanje') {
    return MALANJE_MUNICIPIOS;
  }
  const names = MUNICIPIOS_POR_PROVINCIA[normProv] || [];
  return names.map((name, idx) => ({
    name,
    province: normProv,
    tag: idx === 0 ? `Sede de ${normProv}` : `Município de ${normProv}`,
    featured: idx < 3,
  }));
}

export function getBairroOptionsForMunicipality(municipality?: string): BairroOption[] {
  const normMun = normalizeMunicipioName(municipality || 'Quêssua');
  const cleanMun = normalizeGeoText(normMun);
  if (!cleanMun || cleanMun === 'quessua') {
    return BAIRROS_QUESSUA;
  }
  if (cleanMun === 'malanje') {
    return BAIRROS_MALANJE_SEDE;
  }
  return [
    {
      name: `Sede Municipal de ${normMun}`,
      municipality: normMun,
      zone: 'Sede e Centro',
      comuna: `${normMun} Sede`,
      featured: true,
    },
    {
      name: `Bairro Central (${normMun})`,
      municipality: normMun,
      zone: 'Sede e Centro',
      comuna: `${normMun} Sede`,
    },
    {
      name: `Zona Periurbana / Expansão (${normMun})`,
      municipality: normMun,
      zone: 'Carreira de Tiro e Expansão',
      comuna: `${normMun} Sede`,
    },
    {
      name: `Localidade / Sector Rural (${normMun})`,
      municipality: normMun,
      zone: 'Localidades e Comunas',
      comuna: normMun,
    },
  ];
}

export function inferComunaFromBairroQuessua(bairro?: string): string {
  const clean = normalizeGeoText(bairro);
  const found = BAIRROS_QUESSUA.find((b) => normalizeGeoText(b.name) === clean);
  if (found?.comuna) return found.comuna;
  if (clean.includes('quizang')) return 'Quizenga';
  if (clean.includes('cambax')) return 'Cambaxi';
  if (clean.includes('quissol')) return 'Quissol';
  if (clean.includes('cota')) return 'Cota';
  return 'Quêssua Sede';
}
