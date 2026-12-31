const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/vendor-excel-BPypjdjX.js","assets/rolldown-runtime-9C0vUP4u.js"])))=>i.map(i=>d[i]);
import{i as e}from"./rolldown-runtime-9C0vUP4u.js";import"./excelExport-BHa5TUap.js";import{a as t,c as n,d as r,f as i,i as a,o,p,r as c,s,t as u,u as d}from"./sigeAggregation-DGqbOiI5.js";import{n as f,r as l}from"./angolaEmblem-CUW29Ue6.js";import{gt as m,yt as h}from"./index-BUSzJMpy.js";import{i as g}from"./vendor-motion-CUqbG5K_.js";var _={petroleumDark:`FF0B3D5C`,petroleumMedium:`FF0E7490`,cyanAccent:`FF0891B2`,bgLight:`FFF4F6F9`,zebraEven:`FFF8FAFC`,borderSubtle:`FFE2E8F0`,textDark:`FF1E293B`,textMuted:`FF64748B`,white:`FFFFFFFF`,publicaBg:`FFDBEAFE`,publicaText:`FF1E40AF`,privadaBg:`FFFCE7F3`,privadaText:`FF9D174D`,ppBg:`FFFEF3C7`,ppText:`FF92400E`,validBg:`FFD1FAE5`,validText:`FF065F46`,invalidBg:`FFFEE2E2`,invalidText:`FF991B1B`,totalBg:`FFE0F2FE`,totalText:`FF0B3D5C`};function v(e,t,n,r=_.petroleumMedium){let i=e.addWorksheet(t,{properties:{tabColor:{argb:r}},views:[{state:`frozen`,ySplit:1,showGridLines:!0}]});if(!n||n.length===0)return i.addRow([`Sem dados registados para este relatório`]),i;let a=Object.keys(n[0]);i.columns=a.map(e=>{let t=e.length;for(let r of n){let n=r[e],i=n==null?``:String(n);i.length>t&&(t=i.length)}return{header:e,key:e,width:Math.min(Math.max(t+4,12),44)}});let o=i.getRow(1);o.height=30,o.eachCell(e=>{e.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.petroleumDark}},e.font={name:`Segoe UI`,size:9.5,bold:!0,color:{argb:_.white}},e.alignment={vertical:`middle`,horizontal:`center`,wrapText:!0},e.border={top:{style:`medium`,color:{argb:_.cyanAccent}},bottom:{style:`medium`,color:{argb:_.cyanAccent}},left:{style:`thin`,color:{argb:_.petroleumDark}},right:{style:`thin`,color:{argb:_.petroleumDark}}}}),n.forEach((e,t)=>{let n=i.addRow(e);n.height=22;let r=t%2==1,o=Object.values(e).join(` `).toLowerCase(),p=o.includes(`total geral`)||o.includes(`total consolidado`)||o.includes(`total da rede`);n.eachCell({includeEmpty:!0},(e,t)=>{let n=a[t-1],i=e.value,o=String(i??``).trim();if(e.font={name:`Segoe UI`,size:9.5,color:{argb:p?_.totalText:_.textDark},bold:p},e.border={top:{style:`thin`,color:{argb:_.borderSubtle}},bottom:{style:`thin`,color:{argb:_.borderSubtle}},left:{style:`thin`,color:{argb:_.borderSubtle}},right:{style:`thin`,color:{argb:_.borderSubtle}}},e.fill=p?{type:`pattern`,pattern:`solid`,fgColor:{argb:_.totalBg}}:r?{type:`pattern`,pattern:`solid`,fgColor:{argb:_.zebraEven}}:{type:`pattern`,pattern:`solid`,fgColor:{argb:_.white}},typeof i==`number`?(e.alignment={vertical:`middle`,horizontal:`right`},e.numFmt=Number.isInteger(i)?`#,##0`:`#,##0.0`):e.alignment=o.endsWith(`%`)?{vertical:`middle`,horizontal:`right`}:{vertical:`middle`,horizontal:`left`},n.toUpperCase().includes(`NATUREZA`)){let t=o.toLowerCase();t.includes(`comparticipada`)||t.includes(`público-privada`)||t.includes(`publico-privada`)?(e.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.ppBg}},e.font={name:`Segoe UI`,size:9,bold:!0,color:{argb:_.ppText}},e.alignment={vertical:`middle`,horizontal:`center`}):t.includes(`privada`)?(e.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.privadaBg}},e.font={name:`Segoe UI`,size:9,bold:!0,color:{argb:_.privadaText}},e.alignment={vertical:`middle`,horizontal:`center`}):(t.includes(`pública`)||t===`publica`)&&(e.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.publicaBg}},e.font={name:`Segoe UI`,size:9,bold:!0,color:{argb:_.publicaText}},e.alignment={vertical:`middle`,horizontal:`center`})}n.toUpperCase().includes(`VALIDAÇÃO`)&&(o.toLowerCase().includes(`correcto`)||o.toLowerCase().includes(`correto`)?(e.value=`● Correcto`,e.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.validBg}},e.font={name:`Segoe UI`,size:9,bold:!0,color:{argb:_.validText}},e.alignment={vertical:`middle`,horizontal:`center`}):o.toLowerCase().includes(`inconsistente`)&&(e.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.invalidBg}},e.font={name:`Segoe UI`,size:9,bold:!0,color:{argb:_.invalidText}},e.alignment={vertical:`middle`,horizontal:`center`}))})});let p=i.actualRowCount;return p>1&&a.length>0&&(i.autoFilter={from:{row:1,column:1},to:{row:p,column:a.length}}),i}async function y(l,y){return m({label:`A exportar Relatório Oficial SIGE (.xlsx)`,detail:`A agregar indicadores estatísticos...`,doneDetail:`Ficheiro SIGE oficial descarregado.`,category:`excel`},async m=>{m(15,`A agregar indicadores e carregar insígnia...`);let b=u(l),[x,S]=await Promise.all([f(),g(()=>import(`./vendor-excel-BPypjdjX.js`).then(t=>e(t.n(),1)),__vite__mapDeps([0,1]))]),C=new S.default.Workbook;C.creator=`SIGE - Ministério da Educação (GEPE)`,C.lastModifiedBy=`DME Quêssua`,C.created=new Date,C.modified=new Date,m(32,`A construir Capa, Alunos e Pessoal Docente...`),function(e,t,n){let r=e.addWorksheet(`CAPA`,{properties:{tabColor:{argb:_.petroleumDark}},views:[{showGridLines:!0}]});r.columns=[{width:4},{width:34},{width:38},{width:38},{width:14},{width:14},{width:14},{width:14}],r.mergeCells(`B2:H2`);let i=r.getCell(`B2`);if(i.value=``,i.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.white}},r.getRow(2).height=n?62:12,n?.dataUrl)try{let t=n.dataUrl.split(`,`)[1];if(t){let n=e.addImage({base64:t,extension:`png`});r.addImage(n,{tl:{col:3.15,row:1.08},ext:{width:68,height:68}})}}catch{}r.mergeCells(`B3:H3`);let a=r.getCell(`B3`);a.value=`REPÚBLICA DE ANGOLA — MINISTÉRIO DA EDUCAÇÃO`,a.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.petroleumDark}},a.font={name:`Segoe UI`,size:13,bold:!0,color:{argb:_.white}},a.alignment={vertical:`middle`,horizontal:`center`},r.getRow(3).height=28,r.mergeCells(`B4:H4`);let o=r.getCell(`B4`);o.value=`GABINETE DE ESTUDOS, PLANEAMENTO E ESTATÍSTICA (GEPE), OALE / SIGE`,o.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.petroleumMedium}},o.font={name:`Segoe UI`,size:10.5,bold:!0,color:{argb:_.white}},o.alignment={vertical:`middle`,horizontal:`center`},r.getRow(4).height=24,r.mergeCells(`B5:H5`);let p=r.getCell(`B5`);p.value=`INSTRUMENTO COMPLEMENTAR DE ESTATÍSTICA OFICIAL ${t.meta.anoLectivo}, MUNICÍPIO DE ${t.meta.municipio.toUpperCase()} (${t.meta.provincia.toUpperCase()})`,p.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.cyanAccent}},p.font={name:`Segoe UI`,size:10,bold:!0,color:{argb:_.white}},p.alignment={vertical:`middle`,horizontal:`center`},r.getRow(5).height=22,r.mergeCells(`B7:D7`);let c=r.getCell(`B7`);c.value=`1. IDENTIFICAÇÃO INSTITUCIONAL DO INSTRUMENTO`,c.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.petroleumDark}},c.font={name:`Segoe UI`,size:10,bold:!0,color:{argb:_.white}},c.alignment={vertical:`middle`,horizontal:`left`,indent:1},r.getRow(7).height=24;let s=[[`País`,t.meta.pais,`Instrumento Nacional Homologado`],[`Ministério`,t.meta.ministerio,`Órgão Central Tutelar`],[`Direcção Competente`,t.meta.direccao,`Gabinete de Estudos, Planeamento e Estatística (GEPE)`],[`Província`,t.meta.provincia,`Unidade Provincial`],[`Município`,t.meta.municipio,`Circunscrição Municipal Oficial`],[`Ano Lectivo de Referência`,t.meta.anoLectivo,`Período Oficial de Recolha Censitária`],[`Data da Emissão dos Dados`,t.meta.dataEmissao,`Homologado na Data da Exportação`],[`Responsável Técnico`,t.meta.responsavel,t.meta.cargo],[`Contacto Institucional`,t.meta.contactoInstitucional,`Canal oficial de validação estatística`]],u=8;s.forEach((e,t)=>{let n=r.getRow(u);n.height=20;let i=t%2==1;[`B`,`C`,`D`].forEach((t,n)=>{let a=r.getCell(`${t}${u}`);a.value=e[n],a.font={name:`Segoe UI`,size:9.5,bold:n===0,color:{argb:n===0?_.petroleumDark:_.textDark}},a.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:i?_.zebraEven:_.white}},a.border={top:{style:`thin`,color:{argb:_.borderSubtle}},bottom:{style:`thin`,color:{argb:_.borderSubtle}},left:{style:`thin`,color:{argb:_.borderSubtle}},right:{style:`thin`,color:{argb:_.borderSubtle}}},a.alignment={vertical:`middle`,horizontal:`left`,indent:1}}),u++}),u++,r.mergeCells(`B${u}:D${u}`);let d=r.getCell(`B${u}`);d.value=`2. SÍNTESE DOS PRINCIPAIS INDICADORES MUNICIPAIS (QUÊSSUA)`,d.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.petroleumMedium}},d.font={name:`Segoe UI`,size:10,bold:!0,color:{argb:_.white}},d.alignment={vertical:`middle`,horizontal:`left`,indent:1},r.getRow(u).height=24,u++;let f=t.totaisGerais;[[`Total de Unidades Escolares`,f.totalEscolas,`Escolas activas cadastradas no município`],[`Total de Salas de Aula`,f.totalSalas,`Salas definitivas e provisórias`],[`Total de Turmas em Funcionamento`,f.totalTurmas,`Distribuídas nos 3 turnos (manhã, tarde, noite)`],[`Total de Alunos Matriculados (MF)`,f.totalAlunosMatriculados.mf,`Total Feminino: ${f.totalAlunosMatriculados.f} (${f.totalAlunosMatriculados.mf>0?(f.totalAlunosMatriculados.f/f.totalAlunosMatriculados.mf*100).toFixed(1):0}%)`],[`Total de Alunos Repetentes (MF)`,f.totalAlunosRepetentes.mf,`Total Feminino: ${f.totalAlunosRepetentes.f}`],[`Alunos com Necessidades Especiais (NEE)`,f.totalAlunosNEE.mf,`Total Feminino: ${f.totalAlunosNEE.f}`],[`Total de Pessoal Docente (Professores)`,f.totalDocentes.mf,`Total Feminino: ${f.totalDocentes.f} (${f.totalDocentes.mf>0?(f.totalDocentes.f/f.totalDocentes.mf*100).toFixed(1):0}%)`],[`Total de Pessoal Não Docente`,f.totalNaoDocentes.mf,`Total Feminino: ${f.totalNaoDocentes.f}`]].forEach((e,t)=>{let n=r.getRow(u);n.height=21;let i=t%2==1;[`B`,`C`,`D`].forEach((t,n)=>{let a=r.getCell(`${t}${u}`);a.value=e[n],a.font={name:`Segoe UI`,size:9.5,bold:n===1||n===0,color:{argb:n===1?_.petroleumDark:_.textDark}},a.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:i?_.zebraEven:_.white}},a.border={top:{style:`thin`,color:{argb:_.borderSubtle}},bottom:{style:`thin`,color:{argb:_.borderSubtle}},left:{style:`thin`,color:{argb:_.borderSubtle}},right:{style:`thin`,color:{argb:_.borderSubtle}}},n===1&&typeof e[n]==`number`?(a.numFmt=`#,##0`,a.alignment={vertical:`middle`,horizontal:`right`}):a.alignment={vertical:`middle`,horizontal:`left`,indent:1}}),u++}),u++,r.mergeCells(`B${u}:D${u}`);let l=r.getCell(`B${u}`);l.value=`✓ CONFORMIDADE SIGE: Instrumento 100% numérico e agregado (Zero nomes, Zero B.I., Zero e-mails pessoais).`,l.fill={type:`pattern`,pattern:`solid`,fgColor:{argb:_.validBg}},l.font={name:`Segoe UI`,size:9.5,bold:!0,color:{argb:_.validText}},l.alignment={vertical:`middle`,horizontal:`center`},l.border={top:{style:`medium`,color:{argb:`FF10B981`}},bottom:{style:`medium`,color:{argb:`FF10B981`}},left:{style:`medium`,color:{argb:`FF10B981`}},right:{style:`medium`,color:{argb:`FF10B981`}}},r.getRow(u).height=26}(C,b,x),v(C,`1 - ALUNOS MATRICULADOS`,c(b),_.petroleumMedium),v(C,`2 - PESSOAL_DOCENTE`,r(b),_.petroleumMedium),m(54,`A construir Infraestruturas, Aproveitamento e Repetentes...`),v(C,`3 - INFRAESTRUTURAS`,n(b),_.petroleumMedium),v(C,`4 - APROVEITAMENTO`,t(b),_.cyanAccent),v(C,`5 - ALUNOS REPETENTES`,a(b),_.petroleumMedium),m(72,`A construir NEE, Pessoal Não Docente, Vagas e Consolidado...`),v(C,`6 - NEE`,d(b),_.petroleumMedium),v(C,`7 - PESSOAL_NAO_DOCENTE`,i(b),_.petroleumMedium),v(C,`8 - VAGAS_APROVADAS`,p(l),_.petroleumMedium),v(C,`9 - CONSOLIDADO`,o(b),_.petroleumDark),v(C,`ESCOLAS SEM DADOS`,s(l),_.textMuted);let w=(l.schools?.length||0)===1,T=y||h(l,{isSchoolDirector:w,schoolName:w?l.schools[0]?.name:void 0,extension:`xlsx`});m(88,`A compilar folha de cálculo Excel (.xlsx)...`);let E=await C.xlsx.writeBuffer(),D=new Blob([E],{type:`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`}),O=URL.createObjectURL(D),k=document.createElement(`a`);k.href=O,k.download=T,document.body.appendChild(k),k.click(),document.body.removeChild(k),URL.revokeObjectURL(O)})}async function b(e,t){return m({label:`A gerar Relatório Web Interactivo SIGE (.html)`,detail:`A compilar indicadores e abas interactivas...`,doneDetail:`Relatório Web SIGE descarregado.`,category:`excel`},async n=>{n(30,`A agregar dados e carregar insígnia oficial...`);let r=u(e),i=await f(),a=(e.schools?.length||0)===1,o=t||h(e,{isSchoolDirector:a,schoolName:a?e.schools[0]?.name:void 0,extension:`html`});n(72,`A gerar documento HTML autónomo...`);let p=x(r,e,i?.dataUrl||l()),c=new Blob([p],{type:`text/html;charset=utf-8`}),s=URL.createObjectURL(c),d=document.createElement(`a`);d.href=s,d.download=o,document.body.appendChild(d),d.click(),document.body.removeChild(d),URL.revokeObjectURL(s)})}function x(e,s,u=l()){let f=c(e),m=r(e),h=n(e),g=t(e),_=a(e),v=d(e),y=i(e),b=p(s),x=o(e),S=e.totaisGerais;function C(e){if(!e||e.length===0)return`<tr><td colspan="10" style="padding:20px;text-align:center;">Sem dados</td></tr>`;let t=Object.keys(e[0]),n=`<thead><tr>`;return t.forEach(e=>n+=`<th>${e}</th>`),n+=`</tr></thead><tbody>`,e.forEach(e=>{let r=Object.values(e).join(` `).toLowerCase().includes(`total`);n+=`<tr class="${r?`total-row`:``}">`,t.forEach(t=>{let r=e[t]??``,i=String(r),a=typeof r==`number`,o=``;if(t.toUpperCase().includes(`NATUREZA`)){let e=i.toLowerCase();e.includes(`público-privada`)||e.includes(`publico-privada`)||e.includes(`comparticipada`)?o=`badge-pp`:e.includes(`privada`)?o=`badge-privada`:(e.includes(`pública`)||e===`publica`)&&(o=`badge-publica`)}let p=``;t.toUpperCase().includes(`VALIDAÇÃO`)&&(i.toLowerCase().includes(`correcto`)?p=`pill-valid`:i.toLowerCase().includes(`inconsistente`)&&(p=`pill-invalid`)),n+=o?`<td style="text-align:center;"><span class="badge ${o}">${i}</span></td>`:p?`<td style="text-align:center;"><span class="pill ${p}">● ${i.replace(/^[●\s]+/,``)}</span></td>`:a?`<td style="text-align:right;font-variant-numeric:tabular-nums;">${r.toLocaleString(`pt-AO`)}</td>`:`<td>${i}</td>`}),n+=`</tr>`}),n+=`</tbody>`}return`<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SIGE 2026/2027 — Estatística Oficial, Quêssua</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --surface: #ffffff;
      --border: #e2e8f0;
      --text: #1e293b;
      --muted: #64748b;
      --header-bg: linear-gradient(135deg, #0b3d5c 0%, #0e7490 100%);
      --accent: #0891b2;
      --table-header: #0b3d5c;
      --zebra: #f8fafc;
      --hover: #e0f2fe;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Times New Roman', Times, serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      font-size: 13px;
    }
    header {
      background: var(--header-bg);
      color: #fff;
      padding: 16px 24px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }
    .header-left { display: flex; align-items: center; gap: 14px; }
    .sige-badge {
      background: rgba(255,255,255,0.15);
      border: 1px solid rgba(255,255,255,0.25);
      font-weight: 700;
      font-size: 15px;
      letter-spacing: 1px;
      padding: 8px 12px;
      border-radius: 8px;
    }
    .header-title h1 { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
    .header-title p { font-size: 12px; opacity: 0.9; color: #cffafe; }
    .meta-pills { display: flex; gap: 8px; flex-wrap: wrap; }
    .meta-pill {
      background: rgba(255,255,255,0.15);
      border: 1px solid rgba(255,255,255,0.2);
      padding: 4px 12px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
    }
    .pill-green { background: rgba(16,185,129,0.25); border-color: rgba(52,211,153,0.4); color: #a7f3d0; }
    nav {
      background: #fff;
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 100;
      display: flex;
      overflow-x: auto;
      padding: 0 16px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    .tab-btn {
      padding: 12px 16px;
      background: none;
      border: none;
      border-bottom: 3px solid transparent;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.2s;
    }
    .tab-btn:hover { color: var(--text); }
    .tab-btn.active {
      color: #0b3d5c;
      border-bottom-color: var(--accent);
      font-weight: 700;
    }
    .controls {
      padding: 12px 24px;
      background: #fff;
      border-bottom: 1px solid var(--border);
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      align-items: center;
    }
    .search-input, .filter-select {
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 12px;
      outline: none;
      background: #fff;
    }
    .search-input { min-width: 240px; flex: 1; }
    .search-input:focus, .filter-select:focus { border-color: var(--accent); }
    .main-content { padding: 20px 24px; max-width: 1500px; margin: 0 auto; }
    .tab-pane { display: none; }
    .tab-pane.active { display: block; }
    .capa-container { display: flex; flex-direction: column; gap: 20px; }
    .info-card {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .info-card h2 { font-size: 15px; font-weight: 700; color: #0b3d5c; margin-bottom: 14px; }
    .info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
    .info-item { display: flex; flex-direction: column; gap: 4px; }
    .info-item .label { font-size: 11px; color: var(--muted); text-transform: uppercase; font-weight: 600; }
    .info-item .val { font-size: 13px; font-weight: 600; color: var(--text); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .kpi-card {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .kpi-card .num { font-size: 24px; font-weight: 700; color: #0b3d5c; font-variant-numeric: tabular-nums; }
    .kpi-card .title { font-size: 12px; font-weight: 600; color: var(--muted); }
    .kpi-card .sub { font-size: 11px; color: var(--accent); font-weight: 500; }
    .table-container {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow-x: auto;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th {
      background: var(--table-header);
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      padding: 10px 14px;
      white-space: nowrap;
      border-right: 1px solid rgba(255,255,255,0.1);
    }
    td {
      padding: 10px 14px;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      color: var(--text);
    }
    tr:nth-child(even) { background: var(--zebra); }
    tr:hover { background: var(--hover); }
    tr.total-row { background: #e0f2fe; font-weight: 700; color: #0b3d5c; }
    .badge { padding: 2px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; display: inline-block; }
    .badge-publica { background: #dbeafe; color: #1e40af; }
    .badge-privada { background: #fce7f3; color: #9d174d; }
    .badge-pp { background: #fef3c7; color: #92400e; }
    .pill { padding: 3px 10px; border-radius: 9999px; font-size: 11px; font-weight: 700; display: inline-block; }
    .pill-valid { background: #d1fae5; color: #065f46; }
    .pill-invalid { background: #fee2e2; color: #991b1b; }
    footer {
      padding: 16px 24px;
      text-align: center;
      font-size: 11px;
      color: var(--muted);
      border-top: 1px solid var(--border);
      background: #fff;
      margin-top: 40px;
    }
    .print-official-header {
      display: none;
    }
    @media print {
      header, nav, .controls, footer { display: none !important; }
      .print-official-header {
        display: flex !important;
        flex-direction: column;
        align-items: center;
        text-align: center;
        margin-bottom: 18px;
        padding-bottom: 10px;
        border-bottom: 1.5px solid #0b3d5c;
      }
      .print-official-header img {
        width: 80px !important;
        height: 80px !important;
        object-fit: contain !important;
        display: block !important;
        margin: 0 auto 10px auto !important;
        visibility: visible !important;
        opacity: 1 !important;
      }
      .tab-pane { display: block !important; margin-bottom: 40px; }
      body { background: #fff; }
      .table-container { border: none; box-shadow: none; }
      th { background: #0b3d5c !important; -webkit-print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <header>
    <div class="header-left">
      <div style="background:#fff;border-radius:10px;padding:4px;display:flex;align-items:center;justify-content:center;">
        <img src="${u}" alt="Insígnia da República de Angola" style="width:34px;height:34px;object-fit:contain;display:block;" />
      </div>
      <div class="sige-badge">SIGE</div>
      <div class="header-title">
        <h1>Instrumento Complementar 2026/2027</h1>
        <p>Estatística Oficial, Município de ${e.meta.municipio}, Província de ${e.meta.provincia}</p>
      </div>
    </div>
    <div class="meta-pills">
      <span class="meta-pill">Ano lectivo ${e.meta.anoLectivo}</span>
      <span class="meta-pill">Emissão ${e.meta.dataEmissao}</span>
      <span class="meta-pill pill-green">✓ Apenas dados agregados</span>
      <button onclick="window.print()" style="background:#fff;color:#0b3d5c;border:none;padding:5px 12px;border-radius:6px;font-weight:700;cursor:pointer;font-size:11px;">Imprimir / PDF</button>
    </div>
  </header>

  <nav id="nav-tabs">
    <button class="tab-btn active" onclick="switchTab('capa')">CAPA</button>
    <button class="tab-btn" onclick="switchTab('alunos')">1, Alunos Matriculados</button>
    <button class="tab-btn" onclick="switchTab('docentes')">2, Pessoal Docente</button>
    <button class="tab-btn" onclick="switchTab('infra')">3, Infraestruturas</button>
    <button class="tab-btn" onclick="switchTab('aprov')">4, Aproveitamento</button>
    <button class="tab-btn" onclick="switchTab('rep')">5, Repetentes</button>
    <button class="tab-btn" onclick="switchTab('nee')">6, NEE</button>
    <button class="tab-btn" onclick="switchTab('naodoc')">7, Pessoal Não Docente</button>
    <button class="tab-btn" onclick="switchTab('vagas')">8, Vagas Aprovadas</button>
    <button class="tab-btn" onclick="switchTab('consol')">9, Consolidado</button>
  </nav>

  <div class="controls" id="table-controls">
    <input type="text" id="searchInput" class="search-input" placeholder="Pesquisar nas tabelas...">
    <select id="naturezaSelect" class="filter-select">
      <option value="">Todas as Naturezas</option>
      <option value="Pública">Pública</option>
      <option value="Privada">Privada</option>
      <option value="Público-Privada">Público-Privada</option>
    </select>
    <span id="rowCount" style="font-size:11px;color:var(--muted);margin-left:auto;"></span>
  </div>

  <main class="main-content">
    <div class="print-official-header">
      <img src="${u}" alt="Insígnia da República de Angola" />
      <div style="font-size:12px;font-weight: 700;text-transform:uppercase;color:#0b3d5c;">REPÚBLICA DE ANGOLA</div>
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#1e293b;">${e.meta.ministerio}, ${e.meta.direccao}</div>
      <div style="font-size:10px;font-weight:600;color:#475569;">Província de ${e.meta.provincia}, Município de ${e.meta.municipio}, Ano Lectivo ${e.meta.anoLectivo}</div>
    </div>

    <!-- CAPA -->
    <div id="pane-capa" class="tab-pane active">
      <div class="capa-container">
        <div class="info-card">
          <div style="display:flex;flex-direction:column;align-items:center;text-align:center;margin-bottom:22px;padding:12px 16px 20px;border-bottom:1px solid var(--border);">
            <img src="${u}" alt="Insígnia da República de Angola" style="width:88px;height:88px;object-fit:contain;display:block;margin:0 auto 12px;" />
            <div style="font-size:12px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#0b3d5c;">${e.meta.pais}</div>
            <div style="font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#1e293b;margin-top:3px;">${e.meta.ministerio}</div>
            <div style="font-size:11px;font-weight:500;color:#64748b;margin-top:3px;">${e.meta.direccao}</div>
            <div style="width:56px;height:2px;background:#0891b2;border-radius:999px;margin:12px auto;"></div>
            <h2 style="margin:0;font-size:20px;color:#0b3d5c;">Instrumento Estatístico Oficial — OALE / SIGE</h2>
            <div style="font-size:12px;color:#475569;margin-top:6px;">Município de ${e.meta.municipio}, Província de ${e.meta.provincia}, Ano Lectivo ${e.meta.anoLectivo}</div>
          </div>
          <div class="info-grid">
            <div class="info-item"><span class="label">País</span><span class="val">${e.meta.pais}</span></div>
            <div class="info-item"><span class="label">Ministério</span><span class="val">${e.meta.ministerio}</span></div>
            <div class="info-item"><span class="label">Direcção Central</span><span class="val">${e.meta.direccao}</span></div>
            <div class="info-item"><span class="label">Província</span><span class="val">${e.meta.provincia}</span></div>
            <div class="info-item"><span class="label">Município</span><span class="val">${e.meta.municipio}</span></div>
            <div class="info-item"><span class="label">Ano Lectivo</span><span class="val">${e.meta.anoLectivo}</span></div>
            <div class="info-item"><span class="label">Data de Emissão</span><span class="val">${e.meta.dataEmissao}</span></div>
            <div class="info-item"><span class="label">Responsável</span><span class="val">${e.meta.responsavel}</span></div>
            <div class="info-item"><span class="label">Cargo</span><span class="val">${e.meta.cargo}</span></div>
            <div class="info-item"><span class="label">Contacto</span><span class="val">${e.meta.contactoInstitucional}</span></div>
          </div>
        </div>

        <div class="info-card">
          <h2>Síntese Geral dos Indicadores Municipais (Quêssua)</h2>
          <div class="kpi-grid">
            <div class="kpi-card"><span class="num">${S.totalEscolas}</span><span class="title">Unidades Escolares</span><span class="sub">Rede Activa</span></div>
            <div class="kpi-card"><span class="num">${S.totalSalas}</span><span class="title">Salas de Aula</span><span class="sub">Definitivas e Provisórias</span></div>
            <div class="kpi-card"><span class="num">${S.totalTurmas}</span><span class="title">Turmas</span><span class="sub">Turnos M/T/N</span></div>
            <div class="kpi-card"><span class="num">${S.totalAlunosMatriculados.mf.toLocaleString(`pt-AO`)}</span><span class="title">Alunos Matriculados</span><span class="sub">${S.totalAlunosMatriculados.f.toLocaleString(`pt-AO`)} Feminino</span></div>
            <div class="kpi-card"><span class="num">${S.totalAlunosRepetentes.mf.toLocaleString(`pt-AO`)}</span><span class="title">Alunos Repetentes</span><span class="sub">${S.totalAlunosRepetentes.f.toLocaleString(`pt-AO`)} Feminino</span></div>
            <div class="kpi-card"><span class="num">${S.totalAlunosNEE.mf.toLocaleString(`pt-AO`)}</span><span class="title">Necessidades Especiais</span><span class="sub">${S.totalAlunosNEE.f.toLocaleString(`pt-AO`)} Feminino</span></div>
            <div class="kpi-card"><span class="num">${S.totalDocentes.mf.toLocaleString(`pt-AO`)}</span><span class="title">Pessoal Docente</span><span class="sub">${S.totalDocentes.f.toLocaleString(`pt-AO`)} Feminino</span></div>
            <div class="kpi-card"><span class="num">${S.totalNaoDocentes.mf.toLocaleString(`pt-AO`)}</span><span class="title">Pessoal Não Docente</span><span class="sub">${S.totalNaoDocentes.f.toLocaleString(`pt-AO`)} Feminino</span></div>
          </div>
        </div>
      </div>
    </div>

    <!-- 1, ALUNOS -->
    <div id="pane-alunos" class="tab-pane">
      <div class="table-container"><table>${C(f)}</table></div>
    </div>

    <!-- 2, DOCENTES -->
    <div id="pane-docentes" class="tab-pane">
      <div class="table-container"><table>${C(m)}</table></div>
    </div>

    <!-- 3, INFRAESTRUTURAS -->
    <div id="pane-infra" class="tab-pane">
      <div class="table-container"><table>${C(h)}</table></div>
    </div>

    <!-- 4, APROVEITAMENTO -->
    <div id="pane-aprov" class="tab-pane">
      <div class="table-container"><table>${C(g)}</table></div>
    </div>

    <!-- 5, REPETENTES -->
    <div id="pane-rep" class="tab-pane">
      <div class="table-container"><table>${C(_)}</table></div>
    </div>

    <!-- 6, NEE -->
    <div id="pane-nee" class="tab-pane">
      <div class="table-container"><table>${C(v)}</table></div>
    </div>

    <!-- 7, NAO DOCENTE -->
    <div id="pane-naodoc" class="tab-pane">
      <div class="table-container"><table>${C(y)}</table></div>
    </div>

    <!-- 8, VAGAS APROVADAS -->
    <div id="pane-vagas" class="tab-pane">
      <div class="table-container"><table>${C(b)}</table></div>
    </div>

    <!-- 9, CONSOLIDADO -->
    <div id="pane-consol" class="tab-pane">
      <div class="table-container"><table>${C(x)}</table></div>
    </div>
  </main>

  <footer>
    Documento oficial emitido em conformidade com as directrizes estatísticas do Ministério da Educação de Angola (GEPE/DME), Estritamente Agregado
  </footer>

  <script>
    function switchTab(tabId) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      
      const btn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.getAttribute('onclick').includes(tabId));
      if (btn) btn.classList.add('active');
      const pane = document.getElementById('pane-' + tabId);
      if (pane) pane.classList.add('active');

      document.getElementById('table-controls').style.display = tabId === 'capa' ? 'none' : 'flex';
      filterCurrentTable();
    }

    const searchInput = document.getElementById('searchInput');
    const naturezaSelect = document.getElementById('naturezaSelect');

    function filterCurrentTable() {
      const q = searchInput.value.toLowerCase().trim();
      const nat = naturezaSelect.value.toLowerCase().trim();
      const activePane = document.querySelector('.tab-pane.active');
      if (!activePane) return;
      const rows = activePane.querySelectorAll('tbody tr');
      let visible = 0;

      rows.forEach(r => {
        const text = r.innerText.toLowerCase();
        const matchesSearch = !q || text.includes(q);
        let matchesNat = true;
        if (nat) {
          const normNat = nat.normalize('NFD').replace(/[̀-ͯ]/g, '');
          const normText = text.normalize('NFD').replace(/[̀-ͯ]/g, '');
          if (normNat === 'publico-privada') {
            matchesNat = normText.includes('publico-privada') || normText.includes('comparticipada');
          } else {
            const cleaned = normText.replace(/publico-privada/g, '').replace(/comparticipada/g, '');
            matchesNat = cleaned.includes(normNat);
          }
        }
        if (matchesSearch && matchesNat) {
          r.style.display = '';
          visible++;
        } else {
          r.style.display = 'none';
        }
      });
      document.getElementById('rowCount').innerText = visible + ' linha(s) visíveis';
    }

    searchInput.addEventListener('input', filterCurrentTable);
    naturezaSelect.addEventListener('change', filterCurrentTable);
    switchTab('capa');
  <\/script>
</body>
</html>`}export{y as exportOfficialSigeExcel,b as exportStandaloneSigeHtml};