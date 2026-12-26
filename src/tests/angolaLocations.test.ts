import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANGOLA_PROVINCIAS_LIST,
  ANGOLA_PROVINCIAS_NAMES,
  MALANJE_MUNICIPIOS,
  MUNICIPIOS_POR_PROVINCIA,
  BAIRROS_QUESSUA,
  getMunicipalityOptionsForProvince,
  getBairroOptionsForMunicipality,
  normalizeProvinceName,
  normalizeMunicipioName,
  inferComunaFromBairroQuessua,
} from '../data/angolaLocations';

describe('Catálogo territorial de Angola, Malanje e Quêssua (NDPA Lei n.º 14/24)', () => {
  it('contém exactamente as 21 províncias oficiais de Angola', () => {
    assert.equal(ANGOLA_PROVINCIAS_LIST.length, 21);
    assert.equal(ANGOLA_PROVINCIAS_NAMES.length, 21);
    for (const req of ['Malanje', 'Luanda', 'Cuando', 'Cubango', 'Icolo e Bengo', 'Moxico Leste']) {
      assert.ok(ANGOLA_PROVINCIAS_NAMES.includes(req), `Falta província: ${req}`);
    }
  });

  it('contém os 27 municípios oficiais de Malanje com Quêssua em destaque', () => {
    assert.equal(MALANJE_MUNICIPIOS.length, 27);
    assert.equal(MALANJE_MUNICIPIOS[0].name, 'Quêssua');
    const names = getMunicipalityOptionsForProvince('Malanje').map((m) => m.name);
    assert.equal(names.length, 27);
    assert.ok(names.includes('Malanje'));
    assert.ok(names.includes('Cacuso'));
    assert.ok(names.includes('Calandula'));
  });

  it('disponibiliza municípios para todas as 21 províncias de Angola', () => {
    for (const prov of ANGOLA_PROVINCIAS_NAMES) {
      const muns = MUNICIPIOS_POR_PROVINCIA[prov];
      assert.ok(Array.isArray(muns) && muns.length > 0, `Sem municípios para ${prov}`);
    }
  });

  it('disponibiliza a lista estruturada dos bairros do Quêssua sem escrita livre', () => {
    assert.ok(BAIRROS_QUESSUA.length >= 25);
    const byAccent = getBairroOptionsForMunicipality('Quêssua');
    const withoutAccent = getBairroOptionsForMunicipality('quessua');
    assert.equal(byAccent.length, BAIRROS_QUESSUA.length);
    assert.equal(withoutAccent.length, BAIRROS_QUESSUA.length);
    const names = byAccent.map((b) => b.name);
    for (const bairro of ['Quêssua Sede (Bairro Central)', 'Quêssua-Vila (Missão do Quêssua)', 'Carreira de Tiro', 'Cazeta (Caxeta)', 'Quizanga', 'Cambaxi']) {
      assert.ok(names.includes(bairro), `Falta bairro do Quêssua: ${bairro}`);
    }
  });

  it('normaliza nomes e infere a comuna correcta no Quêssua', () => {
    assert.equal(normalizeProvinceName('cuando cubango'), 'Cubango');
    assert.equal(normalizeProvinceName('malange'), 'Malanje');
    assert.equal(normalizeMunicipioName('quessua', 'Malanje'), 'Quêssua');
    assert.equal(inferComunaFromBairroQuessua('Quizanga'), 'Quizenga');
    assert.equal(inferComunaFromBairroQuessua('Cambaxi'), 'Cambaxi');
    assert.equal(inferComunaFromBairroQuessua('Missão do Quêssua'), 'Quêssua Sede');
  });
});
