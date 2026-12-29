import{i as e}from"./rolldown-runtime-9C0vUP4u.js";import{o as t}from"./vendor-motion-D8y1pZtF.js";import{$n as n,Bi as i,Br as r,Cr as a,Di as o,Dn as s,En as c,Fr as l,Gi as u,Hi as d,Jr as f,Or as p,Pr as m,Un as h,Ur as g,Vi as _,Vn as v,Yi as y,Yn as b,_n as x,ar as S,c as C,da as w,fi as T,fn as E,gn as D,gr as O,hn as ee,ii as k,ir as te,li,mn as re,oa,oi,pi as oe,pn as se,pr as ce,qn as le,ri,rr,s as et,tr as A,ui,vn as nt,yr as rt}from"./index-DvH7YQDN.js";import{C as it,F as at,G as ot,J as st,K as ct,L as lt,M as ut,P as dt,_ as en,c as tn,j as nn,m as rn,n as an,q as on,r as sn,s as cn,t as ln,x as un,y as dn}from"./authApprovalStorage-B8NZbh86.js";import{r as er}from"./vendor-react-Be0sJ9rO.js";import{i as tr}from"./supabase-DE9GHxCw.js";import{i as nr,t as de}from"./adminData-vQ_AL2pY.js";import{u as ir}from"./studentStorage-C3bpsNyb.js";import{c as ar,d as or}from"./schoolStorage-BpLcGQ3M.js";import{It as sr,J as cr,U as lr,Vt as ur,W as dr,b as ei,mt as ti}from"./firestoreSync-890YR-DF.js";import{p as ni}from"./roleCargoService-BfrgHmXZ.js";import{t as ue}from"./SigreCheckbox-CRdBcWuP.js";var j=e(t(),1),M=er(),N=`/app/applet/src/components/common/GoogleSignInButton.tsx`,ii=({onClick:e,disabled:t=!1,label:n=`Continuar com o Google`,className:r=``,isLoading:i=!1})=>M.jsxDEV(`button`,{type:`button`,onClick:e,disabled:t||i,"aria-label":n,className:`group relative inline-flex items-center justify-center h-[44px] px-4 rounded-xl border border-[#dadce0] bg-white text-[#3c4043] font-medium text-sm tracking-[0.25px] select-none cursor-pointer shadow-xs hover:bg-[#f8fafd] hover:border-[#d2e3fc] hover:shadow-[0_1px_3px_0_rgba(60,64,67,0.2),0_4px_8px_3px_rgba(60,64,67,0.1)] active:bg-[#f1f3f4] active:shadow-xs focus:outline-none focus:ring-2 focus:ring-[#1a73e8]/30 transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none disabled:shadow-none ${r}`,style:{fontFamily:`'Google Sans', ui-sans-serif, system-ui, sans-serif`},children:M.jsxDEV(`div`,{className:`flex items-center justify-center gap-3 w-full`,children:[i?M.jsxDEV(`svg`,{className:`w-5 h-5 animate-spin text-[#1a73e8]`,xmlns:`http://www.w3.org/2000/svg`,fill:`none`,viewBox:`0 0 24 24`,children:[M.jsxDEV(`circle`,{className:`opacity-25`,cx:`12`,cy:`12`,r:`10`,stroke:`currentColor`,strokeWidth:`4`},void 0,!1,{fileName:N,lineNumber:42,columnNumber:13},void 0),M.jsxDEV(`path`,{className:`opacity-75`,fill:`currentColor`,d:`M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z`},void 0,!1,{fileName:N,lineNumber:50,columnNumber:13},void 0)]},void 0,!0,{fileName:N,lineNumber:36,columnNumber:11},void 0):M.jsxDEV(`div`,{className:`w-5 h-5 shrink-0 flex items-center justify-center`,children:M.jsxDEV(`svg`,{version:`1.1`,xmlns:`http://www.w3.org/2000/svg`,viewBox:`0 0 48 48`,className:`w-5 h-5 block`,"aria-hidden":`true`,children:[M.jsxDEV(`path`,{fill:`#EA4335`,d:`M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z`},void 0,!1,{fileName:N,lineNumber:65,columnNumber:15},void 0),M.jsxDEV(`path`,{fill:`#4285F4`,d:`M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z`},void 0,!1,{fileName:N,lineNumber:69,columnNumber:15},void 0),M.jsxDEV(`path`,{fill:`#FBBC05`,d:`M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z`},void 0,!1,{fileName:N,lineNumber:73,columnNumber:15},void 0),M.jsxDEV(`path`,{fill:`#34A853`,d:`M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z`},void 0,!1,{fileName:N,lineNumber:77,columnNumber:15},void 0),M.jsxDEV(`path`,{fill:`none`,d:`M0 0h48v48H0z`},void 0,!1,{fileName:N,lineNumber:81,columnNumber:15},void 0)]},void 0,!0,{fileName:N,lineNumber:58,columnNumber:13},void 0)},void 0,!1,{fileName:N,lineNumber:57,columnNumber:11},void 0),M.jsxDEV(`span`,{className:`text-[#3c4043] font-medium text-sm leading-none whitespace-nowrap`,children:i?`A autenticar...`:n},void 0,!1,{fileName:N,lineNumber:85,columnNumber:9},void 0)]},void 0,!0,{fileName:N,lineNumber:34,columnNumber:7},void 0)},void 0,!1,{fileName:N,lineNumber:26,columnNumber:5},void 0);function ai(e){return String(e||``).trim().toLowerCase()}function ae(e){return e===`ativo`||e===`aprovado`||e===`homologado`}function si(e){let t=String(e||``).trim().replace(/\s+/g,` `);if(!t)return{firstName:``,lastName:``};let n=t.split(` `).filter(Boolean),r=n[0]||``,i=n.slice(1).join(` `),a=/^(utilizador|usuario|user|google|conta)$/i.test(r),o=/^(google|utilizador|usuario|user)$/i.test(i);return{firstName:a?``:r,lastName:o?``:i}}var P=`/app/applet/src/components/pages/AuthPage.tsx`,ci=0,ne=[{id:`diretor_geral`,label:`Director Geral`,badge:`Direção Máxima`,icon:S,desc:`Liderança executiva, representação institucional e gestão global da unidade escolar`,prefix:`Director Geral`,baseRole:`diretor`,defaultEmail:`diretor.carl@sigre.med.gov.ao`,defaultFirst:`Carl`,defaultLast:`Mendes`,cargoFull:`Director Geral da Unidade Escolar`},{id:`subdiretor_pedagogico`,label:`Subdirector Pedagógico`,badge:`Pedagógico`,icon:f,desc:`Supervisão pedagógica, planos de aula, avaliações, turmas e rendimento escolar`,prefix:`Subdirector Pedagógico`,baseRole:`diretor`,defaultEmail:`subdiretor.pedagogico@sigre.med.gov.ao`,defaultFirst:`Carlos`,defaultLast:`Silva`,cargoFull:`Subdirector Pedagógico do Iº e IIº Ciclos`},{id:`subdiretor_administrativo`,label:`Director Administrativo`,badge:`Administração`,icon:y,desc:`Gestão administrativa, recursos humanos locais, secretaria escolar e património`,prefix:`Director Adm.`,baseRole:`diretor`,defaultEmail:`subdiretor.adm@sigre.med.gov.ao`,defaultFirst:`Teresa`,defaultLast:`Santos`,cargoFull:`Director Administrativo e Financeiro`},{id:`professor`,label:`Professor(a) / Docente`,badge:`Docência`,icon:rr,desc:`Regência de disciplinas, lançamento de notas contínuas, pautas e assiduidade`,prefix:`Prof.`,baseRole:`professor`,defaultEmail:`docente@sigre.med.gov.ao`,defaultFirst:``,defaultLast:``,cargoFull:`Professor(a) / Docente do Ensino Geral`},{id:`secretario_escolar`,label:`Secretário(a) Escolar`,badge:`Secretaria`,icon:r,desc:`Matrículas, arquivos discentes, declarações com notas e processos administrativos`,prefix:`Secretário(a)`,baseRole:`diretor`,defaultEmail:`secretaria.paula@sigre.med.gov.ao`,defaultFirst:`Paula`,defaultLast:`Costa`,cargoFull:`Secretária Geral da Unidade Escolar`},{id:`coordenador_pedagogico`,label:`Coordenador(a) Pedagógico(a) / de Turno`,badge:`Coordenação`,icon:k,desc:`Coordenação pedagógica de classes, turnos e acompanhamento das mini-pautas`,prefix:`Coord. Pedagógico`,baseRole:`diretor`,defaultEmail:`coord.pedagogico@sigre.med.gov.ao`,defaultFirst:`Coordenação`,defaultLast:`Pedagógica`,cargoFull:`Coordenador(a) Pedagógico(a) / de Turno`}],tt=e=>{if(!e)return;let t=e.schoolRole;if(t===`diretor_geral`||t===`subdiretor_pedagogico`||t===`subdiretor_administrativo`||t===`secretario_escolar`||t===`coordenador_pedagogico`||t===`professor`||t===`coordenador_classe`||t===`coordenador_disciplina`||t===`coordenador_turno`||t===`professor_regular`)return t;let n=`${e.cargoTitle||``} ${e.categoria||``} ${e.category||``} ${e.funcao||``} ${e.prefix||``}`.toLowerCase().normalize(`NFD`).replace(/[\u0300-\u036f]/g,``);if(n.includes(`coordenad`))return`coordenador_pedagogico`;if(n.includes(`administrativo`))return`subdiretor_administrativo`;if(n.includes(`pedagogico`))return`subdiretor_pedagogico`;if(n.includes(`secretari`))return`secretario_escolar`;if(n.includes(`diretor geral`)||n.includes(`director geral`))return`diretor_geral`},F=[{id:`chefe_reparticao`,label:`Chefe de Repartição / Ensino Geral`,badge:`Repartição de Ensino`,icon:n,desc:`Supervisão do ensino primário e secundário, distribuição docente e rede curricular na DME`,prefix:`Chefe de Repartição`,baseRole:`admin`,defaultEmail:`chefe.ensino@sigre.med.gov.ao`,defaultFirst:`Augusto`,defaultLast:`Nvula`,cargoFull:`Chefe de Repartição / Ensino Geral`},{id:`inspetor_escolar`,label:`Inspector(a) Escolar Municipal`,badge:`Inspecção & Auditoria`,icon:m,desc:`Inspecção técnica, auditoria curricular, supervisão pedagógica e conformidade legal na DME`,prefix:`Inspector(a) Escolar`,baseRole:`admin`,defaultEmail:`inspetor.marcos@sigre.med.gov.ao`,defaultFirst:`Marcos`,defaultLast:`Dinis`,cargoFull:`Inspector(a) Escolar Municipal`},{id:`tecnico_estatistica`,label:`Técnico(a) de Planeamento & Estatística`,badge:`Planeamento & Dados`,icon:A,desc:`Consolidação de dados do Censo Escolar, taxas de aprovação, fluxo e infraestrutura na DME`,prefix:`Técnico(a) DME`,baseRole:`admin`,defaultEmail:`estatistica.dme@sigre.med.gov.ao`,defaultFirst:`Helena`,defaultLast:`Manuel`,cargoFull:`Técnico(a) de Planeamento & Estatística`},{id:`tecnico_recursos_humanos`,label:`Técnico(a) de Recursos Humanos / Secretaria`,badge:`Secretaria DME`,icon:te,desc:`Gestão de processos de pessoal, efectividade municipal e expediente da Direcção Municipal`,prefix:`Técnico(a) RH`,baseRole:`admin`,defaultEmail:`rh.dme@sigre.med.gov.ao`,defaultFirst:`Teresa`,defaultLast:`Sebastião`,cargoFull:`Técnico(a) de Recursos Humanos / Secretaria DME`},{id:`diretor_municipal`,label:`Director(a) Municipal da Educação`,badge:`Titular DME`,icon:ri,desc:`Cargo titular exclusivo já provido pela conta oficial dmedoquessua@gmail.com (indisponível para novo cadastro)`,prefix:`Director Municipal`,baseRole:`admin`,defaultEmail:`dmedoquessua@gmail.com`,defaultFirst:`Director Municipal`,defaultLast:`da Educação`,cargoFull:`Director Municipal da Educação de Quêssua`},{id:`admin_sistema`,label:`Administrador(a) Geral do Sistema`,badge:`Conta Central`,icon:u,desc:`Administração central vinculada ao perfil titular da Direcção Municipal (dmedoquessua@gmail.com)`,prefix:`Admin.`,baseRole:`admin`,defaultEmail:`dmedoquessua@gmail.com`,defaultFirst:`Administração`,defaultLast:`Central DME`,cargoFull:`Administrador Geral do Sistema Sigre`}],I=({initialMode:e=`login`,onModeChange:t,onLoginSuccess:n,onBackToHome:r,onOpenQuickServices:u,onNavigateMaps:k,onAuthLoadingChange:A,schools:er,isApkMode:N=!1})=>{let[I,di]=j.useState(e),[ea,ta]=j.useState(!1),[na,ra]=j.useState(null),[ia,aa]=j.useState(!1),[ie,sa]=j.useState(!1),[ca,la]=j.useState(0),[ua,da]=j.useState(null),[eo,to]=j.useState(null),[no,ro]=j.useState(!1);j.useEffect(()=>{let e=!0;return(async()=>{let t=await se();e&&(da(t),to(ee()))})(),()=>{e=!1}},[I]),j.useEffect(()=>{let e=!0,t=Date.now();t-ci>6e4&&(ci=t,or().then(()=>{e&&la(e=>e+1)}).catch(()=>{}));let n=()=>{e&&la(e=>e+1)};return window.addEventListener(`sigre-data-synced`,n),window.addEventListener(`storage`,n),()=>{e=!1,window.removeEventListener(`sigre-data-synced`,n),window.removeEventListener(`storage`,n)}},[]);let L=j.useMemo(()=>{let e=ir(),t=Array.isArray(er)&&er.length>0?er:e.length>0?e:nr;return sr(t,e=>lr(e)||dr(`schools`,e.id)||dr(`schools`,e.name))},[er,I,ca]);j.useEffect(()=>{if(I===`register`&&L.length===0){let e=!0;return de().then(()=>{e&&nr.length>0&&la(e=>e+1)}),()=>{e=!1}}},[I,L.length]);let[io,ao]=j.useState(``),[oo,so]=j.useState(``),[R,co]=j.useState(``),[z,lo]=j.useState(``),[uo,es]=j.useState(``),[ts,ns]=j.useState(!0),[rs,is]=j.useState(!1),[as,B]=j.useState(null),[os,ss]=j.useState(null),[cs,ls]=j.useState(null),[us,V]=j.useState(!1),[ds,ec]=j.useState(!1),[tc,nc]=j.useState(``),[rc,ic]=j.useState(``),[ac,oc]=j.useState(``),[sc,cc]=j.useState(``),[lc,uc]=j.useState(!1),[dc,H]=j.useState(null),[el,tl]=j.useState(!1),[U,nl]=j.useState(`escola`),[W,rl]=j.useState(`diretor_geral`),[G,il]=j.useState(`chefe_reparticao`),[al,ol]=j.useState(``),sl=j.useMemo(()=>en(),[I,ca]);j.useEffect(()=>{if(I===`register`&&U===`administracao`&&sl[G]?.occupied){let e=F.find(e=>!sl[e.id]?.occupied);e&&e.id!==G&&il(e.id)}},[I,U,sl,G]);let[cl,ll]=j.useState(sn[0]),[K,ul]=j.useState(()=>L[0]?.id||``),[q,dl]=j.useState(``),[eu,tu]=j.useState(``),[nu,ru]=j.useState(an[0]),[iu,au]=j.useState(``),[ou,su]=j.useState(null),[cu,lu]=j.useState(null),[uu,du]=j.useState(!1),[ed,td]=j.useState(`escola`),[nd,rd]=j.useState(!1),[J,id]=j.useState(1),[ad,od]=j.useState(!1),[Y,sd]=j.useState(`quessua`),[cd,ld]=j.useState(``),[ud,X]=j.useState({}),[Z,Q]=j.useState({}),[dd,ef]=j.useState(!1),[tf,nf]=j.useState(null),rf=j.useMemo(()=>{let e=cd.normalize(`NFD`).replace(/[\u0300-\u036f]/g,``).trim().toLowerCase();return e?L.filter(t=>{let n=ar(t);return`${t.name||``} ${n.codigoSIGE||t.codigoSIGE||``} ${t.directorName||``} ${t.location||``}`.normalize(`NFD`).replace(/[\u0300-\u036f]/g,``).toLowerCase().includes(e)}):L},[L,cd]);j.useEffect(()=>{if(L.length>0){let e=L.some(e=>e.id===K),t=e?L.find(e=>e.id===K):L[0];e||ul(t.id),ol(t.name);let n=ar(t).endereco?.municipio?.trim();if(n){let e=sn.find(e=>e.toLowerCase().includes(n.toLowerCase())||n.toLowerCase().includes(e.toLowerCase()));e&&ll(e)}}else ul(``),ol(``)},[L,K]),j.useEffect(()=>{if(I!==`register`){su(null),lu(null),du(!1);return}let e=L.find(e=>e.id===K)?.name||L[0]?.name||``,t=`${io} ${oo}`.trim();if(U===`escola`){if(W===`professor`){let n=at(R,q,t,e);if(su(n.found?n:null),q.trim().length>=5){let e=cn(R.trim(),q.trim());e.canLinkExistingTeacher&&e.matchedTeacher?lu(t=>(t?.id!==e.matchedTeacher?.id&&du(!1),e.matchedTeacher||null)):(lu(null),du(!1))}else lu(null),du(!1)}else if(W.includes(`diretor`)){let n=dt(R,q,t,e);su(n.found?n:null),lu(null),du(!1)}else su(null),lu(null),du(!1)}else su(null),lu(null),du(!1)},[I,R,q,io,oo,K,cl,W,U,L]);let af=async(e,r,i,a,o)=>{let s=e.trim().toLowerCase(),c=s===`dmedoquessua@gmail.com`||s.includes(`dmedoquessua`),l=rn(s),u=null;if(c||(await Promise.race([lt(!0).catch(()=>{}),new Promise(e=>setTimeout(e,2500))]),l=rn(s)),!c&&!l.wasDeletedByAdmin&&!un(s,i))try{let t=await ei(e.trim(),8e3);dn(t),u=t.user,l=rn(s)}catch{}let d=!!(l.wasDeletedByAdmin||un(s,i));d&&(u=null);let f=tn(i||``,s,l.app?.biNumber||u?.biNumber||l.registeredUser?.biNumber),p=si(r),m=p.firstName,h=p.lastName,g=!(!f.app||f.status!==`ativo`||f.app.status!==`aprovado`&&!f.app.approvedAt),_=!!(u||l.registeredUser),v=!(f.app||_||!l.teacher&&!l.director&&!l.dmeStaff),y=f.app||f.status===`rejeitado`||f.status===`pendente`?f.status:null,b=function(e){if(e.isDirectorMunicipal||e.isSuperAdmin)return`enter_active`;if(e.mode===`login`&&e.wasDeletedByAdmin)return`blocked_deleted`;let t=ai(e.approvalStatus),n=ai(e.userStatus),r=ai(e.registeredUserStatus);return t===`rejeitado`||(n===`rejeitado`||r===`rejeitado`)&&!e.hasApprovedApplication?`blocked_rejected`:t===`pendente`||!e.hasApprovedApplication&&(n===`pendente`||r===`pendente`)?`pending_homologation`:e.hasApprovedApplication||e.hasExplicitUserRecord&&(ae(n)||ae(r))?`enter_active`:(e.hasPreRegisteredDirectoryOnly||e.hasExplicitUserRecord,`redirect_register`)}({mode:I,email:s,isDirectorMunicipal:c,isSuperAdmin:!1,wasDeletedByAdmin:d,hasApprovedApplication:g,approvalStatus:y,userStatus:u?.status||null,registeredUserStatus:l.registeredUser?.status||null,hasExplicitUserRecord:_,hasPreRegisteredDirectoryOnly:v});if(b===`blocked_deleted`){rd(!1),V(!1),A?.(!1),B(`Esta conta foi apagada pela Administração do Sistema. As suas credenciais anteriores foram revogadas e já não são válidas.`);return}if(b===`blocked_rejected`){rd(!1),V(!1),A?.(!1);let e=f.app?.rejectionReason||u?.rejectionReason||l.registeredUser?.rejectionReason||`Homologação invalidada pela Administração Municipal.`;B(`A sua homologação encontra-se indeferida / invalidada (${e}). O acesso só será restabelecido quando a Direcção Municipal da Educação voltar a validar a sua conta.`);return}if(b===`redirect_register`){rd(!1),V(!1),A?.(!1),co(s),ta(!0),ra({uid:i,photoURL:a,email:s});let e=si(l.teacher?.name||l.director?.name||l.director?.nomeCompleto||l.dmeStaff?.name||``);ao(m||e.firstName||``),so(h||e.lastName||``);let n=l.teacher?.schoolName||l.teacher?.nomeEscola||l.director?.schoolName||l.director?.nomeEscola||``;if(n){let e=ur(L,{schoolId:l.teacher?.schoolId||l.director?.schoolId,schoolName:n});e&&(ul(e.id),ol(e.name))}I!==`register`&&(id(1),od(!1)),ef(!1),X({}),Q({}),B(null),ss(null),di(`register`),t?.(`register`),ls(v?`O e-mail ${s} foi verificado pelo Google e está bloqueado para esta inscrição. Localizámos dados pré-registados, mas ainda não possui conta homologada: complete todos os campos obrigatórios e aguarde a homologação da Direcção Municipal da Educação.`:`O e-mail ${s} foi verificado pelo Google e está bloqueado para esta inscrição. Preencha os restantes dados obrigatórios (perfil, escola/unidade, nome completo, B.I., telefone e palavra-passe) para concluir o pedido e aguardar homologação da Direcção Municipal da Educação.`),setTimeout(()=>{window.scrollTo({top:0,behavior:`smooth`});let e=document.getElementById(`auth-card-container`);e&&e.scrollIntoView({behavior:`smooth`,block:`start`})},80);return}if(b===`pending_homologation`){rd(!1),V(!1),A?.(!1);let e=f.app,t=u||l.registeredUser,r=!!(e?e.scope===`administracao`||e.type===`membro_dme`||e.adminRole:t?.scope===`administracao`||t?.role===`admin`||t?.adminRole||t?.adminStaffRole),o=r?e?.adminRole||t?.adminRole||t?.adminStaffRole||`chefe_reparticao`:void 0,c=r?F.find(e=>e.id===o):void 0,d=m||t?.firstName||si(e?.fullName).firstName||`Utilizador`,p=h||t?.lastName||si(e?.fullName).lastName||``;n(ni({id:e?.userId||t?.id||i||`usr_`+Date.now(),firstName:d,lastName:p,email:s,role:r?`admin`:e?.type===`professor`||e?.schoolRole===`professor`||t?.role===`professor`||t?.schoolRole===`professor`?`professor`:`diretor`,scope:r?`administracao`:e?.scope||t?.scope||`escola`,schoolRole:r?void 0:e?.schoolRole||t?.schoolRole,adminRole:o,adminStaffRole:o,cargoTitle:e?.roleRequested||t?.cargoTitle||c?.label||`Candidato Institucional`,schoolName:r?`Direcção Municipal da Educação de Quêssua`:e?.schoolName||t?.schoolName||`Unidade Escolar`,schoolId:r?void 0:e?.schoolId||t?.schoolId,municipalityOrDepartment:e?.municipality||t?.municipalityOrDepartment||`Quêssua`,titlePrefix:r?c?.prefix||`Quadro DME`:e?.type===`professor`||e?.schoolRole===`professor`||t?.role===`professor`?`Prof.`:`Director`,greeting:`Olá ${d}`,avatar:a||t?.avatar||void 0,biNumber:e?.biNumber||t?.biNumber,phone:e?.phone||t?.phone,status:`pendente`}));return}let x=`diretor`,S=`escola`,C,w,T=c?`Director Municipal da Educação de Quêssua`:`Quadro Institucional`,E=c?`Dr.`:`Sr(a).`,D,O;if(c)x=`admin`,S=`administracao`,w=`diretor_municipal`,T=`Director Municipal da Educação de Quêssua`,E=`Dr.`,D=`Direcção Municipal da Educação de Quêssua`,m=`Director Municipal`,h=`da Educação`;else if(f.app){let e=f.app;if(e.scope===`administracao`||e.type===`membro_dme`||e.adminRole){let t=F.find(t=>t.id===e.adminRole);x=`admin`,S=`administracao`,C=void 0,w=e.adminRole||`chefe_reparticao`,T=e.roleRequested||t?.label||`Chefe de Repartição / Ensino Geral`,E=t?.prefix||T,D=`Direcção Municipal da Educação de Quêssua`,O=void 0}else{let t=ne.find(t=>t.id===e.schoolRole);S=`escola`,C=e.schoolRole||(e.type===`professor`?`professor`:`diretor_geral`),w=void 0,x=e.type===`professor`||e.schoolRole===`professor`?`professor`:`diretor`,T=e.roleRequested||t?.label||(x===`professor`?`Professor(a) / Docente`:`Director(a) Geral`),E=t?.prefix||(x===`professor`?`Prof.`:`Director`),D=e.schoolName,O=e.schoolId}let t=(e.fullName||``).trim().split(` `);t[0]&&(m=t[0]),t.length>1&&(h=t.slice(1).join(` `))}else if(u){let e=tt(u),t=e===`diretor_geral`||e===`subdiretor_pedagogico`||e===`subdiretor_administrativo`||e===`secretario_escolar`||e===`coordenador_pedagogico`,n=e?ne.find(t=>t.id===e):void 0;x=u.role===`admin`?`admin`:t?`diretor`:u.role===`professor`?`professor`:`diretor`,S=u.scope||S,C=e||u.schoolRole,w=u.adminRole||u.adminStaffRole,T=u.cargoTitle||u.roleTitle||n?.label||T,D=u.schoolName,O=u.schoolId,E=u.titlePrefix||n?.prefix||E,u.firstName&&(m=u.firstName),u.lastName&&(h=u.lastName)}else if(l.dmeStaff){let e=l.dmeStaff,t=e.role||`chefe_reparticao`,n=F.find(e=>e.id===t)||F[0];x=`admin`,S=`administracao`,C=void 0,w=t,T=e.cargoTitle||n.label,E=n.prefix,D=e.department||`Direcção Municipal da Educação de Quêssua`,O=void 0;let r=(e.name||``).trim().split(` `);r[0]&&(m=r[0]),r.length>1&&(h=r.slice(1).join(` `))}else if(l.teacher){let e=l.teacher,t=tt(e)||`professor`,n=ne.find(e=>e.id===t);if(x=t===`professor`?`professor`:`diretor`,S=`escola`,C=t,w=void 0,T=n?.label||`Professor(a) / Docente`,E=n?.prefix||`Prof.`,D=e.schoolName||e.nomeEscola,O=e.schoolId,e.name){let t=e.name.trim().split(` `);t[0]&&(m=t[0]),t.length>1&&(h=t.slice(1).join(` `))}}else if(l.director){let e=l.director;x=`diretor`,S=`escola`,C=`diretor_geral`,w=void 0,T=`Director(a) Geral`,E=`Director`,D=e.schoolName||e.nomeEscola,O=e.schoolId;let t=e.name||e.nomeCompleto||``;if(t){let e=t.trim().split(` `);e[0]&&(m=e[0]),e.length>1&&(h=e.slice(1).join(` `))}}else o===`professor`?(x=`professor`,S=`escola`,C=`professor`,w=void 0,T=`Professor(a) / Docente`,E=`Prof.`):o===`diretor`&&(x=`diretor`,S=`escola`,C=`diretor_geral`,w=void 0,T=`Director(a) Geral`,E=`Director`);if(S===`escola`){let e=ur(L,{schoolId:O,schoolName:D});e?(D=e.name,O=e.id):D||(D=L[0]?.name||`Unidade Escolar`,O=L[0]?.id)}let ee=l.registeredUser,k=ee&&(ee._cargoUpdatedAt||0)>=(f.app?._updatedAt||0)?ee:null,te=ni({id:f.app?.userId||u?.id||i||(c?`usr_dme_quessua`:`usr_google_`+Date.now()),firstName:k?.firstName||m,lastName:k?.lastName||h,email:s,role:k?.role||x,scope:k?.scope||S,schoolRole:k?k.schoolRole:C,adminRole:k?k.adminRole||k.adminStaffRole:w,adminStaffRole:k?k.adminStaffRole||k.adminRole:w,cargoTitle:k?.cargoTitle||T,schoolName:k?.schoolName||D||(S===`administracao`?`Direcção Municipal da Educação de Quêssua`:L[0]?.name||`Unidade Escolar`),schoolId:k?.schoolId||(S===`escola`?O:void 0),municipalityOrDepartment:`Quêssua`,titlePrefix:k?.titlePrefix||E,greeting:`Olá ${E} ${m}`,avatar:a||u?.avatar||void 0,biNumber:f.app?.biNumber||u?.biNumber,phone:f.app?.phone||u?.phone,approvedAt:f.app?.approvedAt||u?.approvedAt,approvedBy:f.app?.approvedBy||u?.approvedBy,status:`ativo`,_cargoUpdatedAt:k?._cargoUpdatedAt||u?._cargoUpdatedAt});u?.status===`pendente`&&ti(te).catch(()=>{}),n(te)},of=async()=>{try{rd(!0),B(null),ss(null),ls(null);let e=await C();if(!e||e.cancelled||e.redirected)return;if(e.user&&e.user.email){try{sessionStorage.removeItem(`sigre_supabase_oauth_pending`)}catch{}await af(e.user.email,e.user.displayName||`Utilizador Google`,e.user.uid,e.user.photoURL);return}if(e.popupBlocked){B(`O navegador bloqueou a janela de início de sessão Google. Permita pop-ups para este site ou entre com o seu e-mail e palavra-passe abaixo.`);return}if(e.unauthorizedDomain){let e=typeof window<`u`?window.location.hostname:`este domínio`;B(`O início de sessão com Google ainda não está autorizado para "${e}". Adicione o domínio nas definições de autenticação ou entre com o seu e-mail e palavra-passe abaixo.`);return}if(e.error){B(e.error);return}B(`Não foi possível concluir o início de sessão com Google. Tente novamente ou utilize o seu e-mail e palavra-passe institucionais.`)}catch(e){console.warn(`Google sign-in tentativa capturada:`,e?.message||e),B(`Não foi possível iniciar sessão com Google neste momento. Utilize o seu e-mail e palavra-passe institucionais.`)}finally{rd(!1)}},sf=j.useRef(!1);j.useEffect(()=>{if(!tr()||sf.current||!(()=>{try{let e=sessionStorage.getItem(`sigre_supabase_oauth_pending`)===`1`,t=typeof window<`u`&&window.location.hash||``,n=typeof window<`u`&&window.location.search||``;return e||t.includes(`access_token=`)||n.includes(`code=`)}catch{return!1}})())return;let e=!0;return et().then(async t=>{if(e&&t&&t.email&&!sf.current){sf.current=!0;try{sessionStorage.removeItem(`sigre_supabase_oauth_pending`)}catch{}rd(!0);try{await af(t.email,t.displayName,t.uid,t.photoURL)}finally{e&&rd(!1)}}}).catch(()=>{}),()=>{e=!1}},[]),j.useEffect(()=>{di(t=>(t!==e&&(B(null),ss(null),ls(null),ta(!1),ra(null),e===`register`&&id(1)),e)),window.scrollTo({top:0,behavior:`smooth`})},[e]);let cf=e=>{di(e),t?.(e),B(null),ss(null),ls(null),ta(!1),ra(null),ec(!1),ef(!1),X({}),Q({}),e===`register`&&id(1)},lf=e=>{X(t=>{let n={...t};return delete n[e],n}),Q({}),B(null)},$=e=>{Q(t=>{if(!t[e])return t;let n={...t};return delete n[e],n})},uf=e=>{if(lf(e),e===1)return U?ad?U===`administracao`&&sl[G]?.occupied?(X(e=>({...e,1:`O cargo selecionado já se encontra ocupado (${sl[G]?.holderName}). Selecione uma função disponível.`})),!1):!0:(X(e=>({...e,1:`Selecione a função que desempenha na instituição.`})),!1):(X(e=>({...e,1:`Selecione o âmbito institucional.`})),!1);if(e===2){let e={};return Y?U===`escola`&&!K?(e.school=`Selecione a unidade escolar.`,Q(e),X(e=>({...e,2:`Selecione a unidade escolar associada à sua conta.`})),!1):!0:(e.municipality=`Selecione o município.`,Q(e),X(e=>({...e,2:`Informe o município ou repartição.`})),!1)}if(e===3){let e=(ea&&na?.email?na.email:R).trim(),t={},n=[[`bi`,q,`Informe o número do Bilhete de Identidade.`],[`phone`,eu,`Informe o seu telefone.`],[`firstName`,io,`Informe o seu primeiro nome.`],[`lastName`,oo,`Informe o seu sobrenome.`],[`email`,e,`Informe o seu e-mail institucional.`],[`password`,z,`Defina uma palavra-passe.`]];for(let[e,r,i]of n)if(!r.trim())return t[e]=i,Q(t),X(e=>({...e,3:i})),!1;return/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)?z.length<6?(t.password=`A palavra-passe deve ter pelo menos 6 caracteres.`,Q(t),X(e=>({...e,3:`A palavra-passe deve ter pelo menos 6 caracteres.`})),!1):uo.trim()?z===uo?rs?!0:(t.terms=`Aceite os termos de uso e a política de privacidade.`,Q(t),X(e=>({...e,3:`Aceite os termos de uso e a política de privacidade.`})),!1):(t.passwordConfirm=`As palavras-passe não coincidem.`,Q(t),X(e=>({...e,3:`As palavras-passe informadas não coincidem.`})),!1):(t.passwordConfirm=`Confirme a sua palavra-passe.`,Q(t),X(e=>({...e,3:`Confirme a sua palavra-passe.`})),!1):(t.email=`Informe um e-mail válido.`,Q(t),X(e=>({...e,3:`Informe um e-mail institucional válido.`})),!1)}return!0},df=()=>{uf(J)&&J<3&&(id(e=>e+1),window.innerWidth<1e3&&document.getElementById(`sigre-register-form-panel`)?.scrollIntoView({behavior:`smooth`,block:`start`}))},ep=()=>{J>1&&(lf(J),id(e=>e-1),window.innerWidth<1e3&&document.getElementById(`sigre-register-form-panel`)?.scrollIntoView({behavior:`smooth`,block:`start`}))},tp=async e=>{if(e.preventDefault(),B(null),I===`login`){let e=R.trim().toLowerCase();if(!e||!z){B(`Por favor, informe o seu e-mail e a sua palavra-passe.`);return}V(!0),A?.(!0,`login`);try{let t=e===`dmedoquessua@gmail.com`,r=rn(e),i=null,a=null,o=null,s=null,c=null,l=!1;if(lt(!0).catch(()=>{}),!t&&!r.wasDeletedByAdmin&&!un(e))try{let t=await ei(R.trim(),8e3);l=t.timedOut,i=t.user,a=t.application,o=t.director,s=t.teacher,c=t.dmeStaff,dn(t),r=rn(e)}catch{}if(r.wasDeletedByAdmin||un(e)){V(!1),A?.(!1),B(`Esta conta foi apagada pela Administração do Sistema. As suas credenciais foram revogadas e já não têm validade para aceder à plataforma.`);return}if(i&&un(i.id,i.email,i.biNumber)&&(i=null),!(t||r.exists||i||a||o||s||c)){V(!1),A?.(!1),B(l?`Não foi possível contactar a base de dados de contas a tempo (ligação lenta). Verifique a sua ligação à internet e tente iniciar sessão novamente.`:`Nenhuma conta registada foi localizada para este endereço de e-mail. Crie a sua própria conta antes de iniciar sessão.`);return}let u=[i?.passwordVerifier,a?.passwordVerifier,r.app?.passwordVerifier,r.registeredUser?.passwordVerifier,r.expectedVerifier,o?.passwordVerifier,s?.passwordVerifier,c?.passwordVerifier].filter(e=>typeof e==`string`&&e.trim().length>0);if(!(t||u.length>0||ct(e))){V(!1),A?.(!1),nc(e),ic(``),oc(z.length>=6?z:``),H(``),tl(!1),ec(!0),B(`A sua conta foi localizada na nuvem, mas ainda não tem palavra-passe definida neste domínio. Confirme o seu número de BI na janela aberta para activar a palavra-passe.`);return}if(!st(e,z,u)){V(!1),A?.(!1),B(`A palavra-passe introduzida está incorrecta para esta conta. Verifique todos os caracteres ou utilize "Esqueceu a palavra-passe?".`);return}let d=`escola`,f,p,m=`diretor`,h=``,g=``,_=io.trim()||`Utilizador`,v=oo.trim()||`Sigre`,y=`Unidade Escolar`,b,x=`usr_`+Date.now();if(t)d=`administracao`,p=`diretor_municipal`,m=`admin`,h=`Director Municipal da Educação de Quêssua`,g=`Dr.`,_=`Director Municipal`,v=`da Educação`,y=`Direcção Municipal da Educação de Quêssua`,x=`usr_dme_quessua`;else if(r.app){let e=r.app;x=e.userId||e.id||x;let t=(e.fullName||``).trim().split(` `);if(t[0]&&(_=t[0]),t.length>1&&(v=t.slice(1).join(` `)),e.scope===`administracao`||e.type===`membro_dme`||e.adminRole){let t=e.adminRole||`chefe_reparticao`;if(!e.adminRole&&e.roleRequested){let n=e.roleRequested.toLowerCase();t=n.includes(`inspetor`)||n.includes(`inspector`)?`inspetor_escolar`:n.includes(`estatística`)||n.includes(`estatistica`)||n.includes(`planeamento`)?`tecnico_estatistica`:n.includes(`recursos humanos`)||n.includes(`secretaria`)?`tecnico_recursos_humanos`:`chefe_reparticao`}let n=F.find(e=>e.id===t)||F[0];d=`administracao`,p=t,f=void 0,m=`admin`,h=e.roleRequested||n.label,g=n.prefix,y=`Direcção Municipal da Educação de Quêssua`,b=void 0}else{let t=e.type===`professor`||e.schoolRole===`professor`,n=e.schoolRole||(t?`professor`:`diretor_geral`),r=ne.find(e=>e.id===n)||ne[0];d=`escola`,f=n,p=void 0,m=t?`professor`:`diretor`,h=e.roleRequested||r.label,g=r.prefix,y=e.schoolName||``,b=e.schoolId}}else if(r.dmeStaff){let e=r.dmeStaff,t=e.role||`chefe_reparticao`,n=F.find(e=>e.id===t)||F[0],i=(e.name||``).trim().split(` `);i[0]&&(_=i[0]),i.length>1&&(v=i.slice(1).join(` `)),d=`administracao`,p=t,f=void 0,m=`admin`,h=e.cargoTitle||n.label,g=n.prefix,y=e.department||`Direcção Municipal da Educação de Quêssua`,x=e.id||x}else if(i){let e=tt(i),t=e===`diretor_geral`||e===`subdiretor_pedagogico`||e===`subdiretor_administrativo`||e===`secretario_escolar`||e===`coordenador_pedagogico`,n=e?ne.find(t=>t.id===e):void 0;x=i.id||x,_=i.firstName||_,v=i.lastName||v,d=i.scope||(i.role===`admin`?`administracao`:`escola`),f=e||i.schoolRole,p=i.adminRole||i.adminStaffRole,m=i.role===`admin`?`admin`:t?`diretor`:i.role===`professor`?`professor`:`diretor`,h=i.cargoTitle||i.roleTitle||n?.label||`Utilizador Institucional`,g=i.titlePrefix||n?.prefix||``,y=i.schoolName||``,b=i.schoolId}else if(r.teacher){let e=r.teacher,t=tt(e)||`professor`,n=ne.find(e=>e.id===t),i=(e.name||``).trim().split(` `);i[0]&&(_=i[0]),i.length>1&&(v=i.slice(1).join(` `)),d=`escola`,f=t,p=void 0,m=t===`professor`?`professor`:`diretor`,h=n?.label||`Professor(a) / Docente`,g=n?.prefix||`Prof.`,y=e.schoolName||e.nomeEscola||``,b=e.schoolId,x=e.id||x}else if(r.director){let e=r.director,t=(e.name||e.nomeCompleto||``).trim().split(` `);t[0]&&(_=t[0]),t.length>1&&(v=t.slice(1).join(` `)),d=`escola`,f=`diretor_geral`,p=void 0,m=`diretor`,h=`Director(a) Geral`,g=`Director Geral`,y=e.schoolName||e.nomeEscola||``,b=e.schoolId,x=e.id||x}if(d===`escola`){let e=ur(L,{schoolId:b,schoolName:y});e?(y=e.name,b=e.id):y&&y!==`Unidade Escolar`||(y=L[0]?.name||`Unidade Escolar`,b=L[0]?.id)}let S={id:x,firstName:_,lastName:v,email:e,role:m,scope:d,schoolRole:d===`escola`?f:void 0,adminRole:d===`administracao`?p:void 0,cargoTitle:h,schoolName:y,schoolId:d===`escola`?b:void 0,municipalityOrDepartment:cl||`Quêssua (Malanje)`,titlePrefix:g,greeting:`Olá ${g?g+` `:``}${_}`,rememberMe:ts},C=tn(S.id,e,r.app?.biNumber||i?.biNumber);if(C.app){let e=C.app;e.biNumber&&(S.biNumber=e.biNumber),e.phone&&(S.phone=e.phone),e.subject&&(S.subject=e.subject),e.gradeClass&&(S.gradeClass=e.gradeClass),e.nivelAcademico&&(S.nivelAcademico=e.nivelAcademico),typeof e.anosServico==`number`&&(S.anosServico=e.anosServico),e.regimeTrabalho&&(S.regimeTrabalho=e.regimeTrabalho),e.approvedAt&&(S.approvedAt=e.approvedAt),e.approvedBy&&(S.approvedBy=e.approvedBy),S.approverTargetRole=`admin`,S.approverTargetEmail=ln,S.approverTargetSchoolName=e.schoolName}i&&(i.firstName&&(S.firstName=i.firstName),i.lastName!==void 0&&(S.lastName=i.lastName),i.phone&&(S.phone=i.phone),i.biNumber&&(S.biNumber=i.biNumber),i.numeroMecanograficoOuNif&&(S.numeroMecanograficoOuNif=i.numeroMecanograficoOuNif),i.cargoTitle&&(S.cargoTitle=i.cargoTitle),i.schoolName&&(S.schoolName=i.schoolName),i.avatar&&(S.avatar=i.avatar));try{let t=localStorage.getItem(`ucore_profile_extra_${e}`);if(t){let e=JSON.parse(t);if(e.name&&typeof e.name==`string`){let t=e.name.trim().split(/\s+/).filter(Boolean);t[0]&&(S.firstName=t[0]),S.lastName=t.slice(1).join(` `)}e.phone&&(S.phone=e.phone),e.biNumber&&(S.biNumber=e.biNumber),e.agentNumber&&(S.numeroMecanograficoOuNif=e.agentNumber),e.roleTitle&&(S.cargoTitle=e.roleTitle),e.schoolName&&(S.schoolName=e.schoolName),e.avatar&&(S.avatar=e.avatar)}}catch{}if(S.greeting=`Olá ${S.titlePrefix?S.titlePrefix+` `:``}${S.firstName}`,!t&&(C.status===`rejeitado`||i?.status===`rejeitado`&&C.status!==`ativo`||r.registeredUser?.status===`rejeitado`&&C.status!==`ativo`)){let e=C.app?.rejectionReason||i?.rejectionReason||r.registeredUser?.rejectionReason||`Homologação invalidada pela Administração Municipal.`;B(`A sua homologação encontra-se invalidada / recusada pela Administração (${e}). A sua conta está INATIVA mesmo com as suas credenciais — aguarde nova validação pela Administração para recuperar o acesso.`),V(!1),A?.(!1);return}C.status===`pendente`&&!t?(S.status=`pendente`,S.approverTargetRole=`admin`,S.approverTargetEmail=ln,ss(`A sua candidatura como ${S.cargoTitle} encontra-se em análise na conta central da Direção Municipal da Educação (${ln}). Redirecionando para o acompanhamento...`)):(S.status=`ativo`,S.rejectionReason=``,S.passwordVerifier=u[0]||ot(e,z),t||i&&i.passwordVerifier&&i.status!==`pendente`&&i.status!==`rejeitado`||ti(S).catch(()=>{}));let w=r.registeredUser,T=t?null:[w,i].filter(e=>!!(e&&e._cargoUpdatedAt)).sort((e,t)=>(t._cargoUpdatedAt||0)-(e._cargoUpdatedAt||0))[0];T&&(T._cargoUpdatedAt||0)>=(r.app?._updatedAt||0)&&(S.role=T.role,S.scope=T.scope,S.adminRole=T.adminRole||T.adminStaffRole,S.adminStaffRole=T.adminStaffRole||T.adminRole,S.schoolRole=T.schoolRole,S.cargoTitle=T.cargoTitle,S.schoolName=T.schoolName||S.schoolName,S.schoolId=T.schoolId,S.titlePrefix=T.titlePrefix||S.titlePrefix,S._cargoUpdatedAt=T._cargoUpdatedAt);let E=ni(S);V(!1),A?.(!1),n(E)}catch(e){console.error(`Erro ao autenticar:`,e),V(!1),A?.(!1),B(`Erro ao verificar as credenciais na base de dados. Tente novamente.`)}}else{if(!uf(3))return;V(!0),B(null),X({});try{lt().catch(()=>{});let e=(ea&&na?.email?na.email:R).trim(),t=cn(e,q.trim()),n=!!(t.canLinkExistingTeacher&&t.matchedTeacher&&U===`escola`&&W===`professor`),r=n&&uu?t.matchedTeacher:null;if(t.duplicate&&!r){if(V(!1),A?.(!1),n&&t.matchedTeacher){lu(t.matchedTeacher);let e=`Encontrámos a ficha docente de ${t.matchedTeacher.name} (${t.matchedTeacher.schoolName||`Escola`}). Volte ao passo anterior e confirme "Sim, é a minha ficha — vincular conta" para enviar o pedido sem duplicação.`;B(e),X(t=>({...t,2:e,3:e}));return}let e=t.reason||`Este e-mail ou BI já pertence a outro utilizador registado.`;B(e),X(t=>({...t,3:e}));return}if(U===`administracao`){let e=en(),t=F.find(e=>e.id===G)||F[0];if(e[G]?.occupied){V(!1),A?.(!1);let n=`O cargo de "${t.label}" na Direcção Municipal da Educação já se encontra ocupado (${e[G].holderName}). Através da existência da conta oficial da DME, não é permitido cadastrar outro utilizador com o mesmo cargo.`;B(n),X(e=>({...e,3:n}));return}}let i=io.trim(),a=U===`escola`?ne.find(e=>e.id===W)||ne[0]:F.find(e=>e.id===G)||F[0],o=a.prefix,s=a.baseRole,c=a.label,l=L.length>0?L.find(e=>e.id===K)||L[0]:null,u=U===`escola`?r?.schoolName||l?.name||al||`Unidade Escolar Municipal`:`Direcção Municipal da Educação de Quêssua`,d=U===`escola`&&(r?.schoolId||l?.id||K)||void 0,f=U===`administracao`?`membro_dme`:W===`diretor_geral`?`diretor`:W===`professor`?`professor`:`funcionario`,p=na?.uid||`usr_`+Date.now(),m=on(e,z).verifier||ot(e,z),h=`admin`,g=`Director Municipal da Educação (${ln})`,_=ln,v=e.toLowerCase(),y={id:p,firstName:i,lastName:oo.trim()||`Sigre`,email:v,role:s,scope:U,schoolRole:U===`escola`?W:void 0,adminRole:U===`administracao`?G:void 0,cargoTitle:c,schoolName:u,schoolId:d,municipalityOrDepartment:cl,titlePrefix:o,greeting:`Olá ${o} ${i}`,avatar:na?.photoURL||void 0,rememberMe:!0,status:`pendente`,biNumber:q.trim(),phone:eu.trim()||``,subject:U===`escola`&&W===`professor`?nu:void 0,gradeClass:void 0,isPreRegistered:U===`escola`&&!!ou?.found,submittedAt:new Date().toLocaleString(`pt-AO`),approverTargetRole:h,approverTargetSchoolName:u,approverTargetEmail:_,passwordVerifier:m},b=[ti(y).catch(()=>{})];{let e={id:`app-${f}-${Date.now()}`,userId:p,type:f,scope:U,schoolRole:U===`escola`?W:void 0,adminRole:U===`administracao`?G:void 0,roleRequested:c,fullName:`${i} ${oo.trim()||`Sigre`}`.trim(),email:v,phone:eu.trim()||``,biNumber:q.trim(),schoolName:u,schoolId:d,municipality:cl,targetApproverRole:h,targetApproverEmail:_,approverDirectorName:g,subject:U===`escola`&&W===`professor`?nu:void 0,gradeClass:void 0,status:`pendente`,isPreRegistered:U===`escola`&&!!(ou?.found||r),preRegisteredDetails:U===`escola`?r?`Pedido de vínculo à ficha docente existente (${r.name} • ${r.schoolName||u})`:ou?.details:void 0,linkedTeacherId:r?.id,isLinkRequest:!!r,numeroAgente:r?.numeroAgente,createdAt:new Date().toLocaleString(`pt-AO`),passwordVerifier:m,notes:U===`administracao`?`Inscrição para o cargo de ${c} no quadro da Direcção Municipal da Educação de Quêssua. Enviada ao Administrador Central (${ln}) para homologação.`:r?`Pedido de vínculo de conta à ficha docente existente de "${r.name}" (${r.schoolName||u}). Ao homologar, os dados oficiais já registados serão mantidos sem duplicação.`:ou?.found?`Registo pré-existente localizado para "${u}". Enviado directamente à conta central da Direcção Municipal da Educação (${ln}) para homologação.`:`Inscrição de ${c} (${u}) enviada directamente à conta central da Direcção Municipal da Educação (${ln}) para homologação.`};nn(e),b.push(ut(e,y).catch(()=>{}))}if(await Promise.race([Promise.allSettled(b),new Promise(e=>setTimeout(e,6e3))]),nf(y),ef(!0),ss(null),A?.(!1),N){let e=D();(async()=>{let t=await se();x({isApkMode:!0,email:y.email,isNewApkRegistration:!0,capabilities:t,hasBinding:!1,isDismissed:!1,apkOpenCount:1,apkNewRegistrationCount:e})&&nt({reason:`onboarding_new_15`,email:y.email,userName:y.fullName||`${y.firstName} ${y.lastName}`.trim()})})()}}catch(e){console.error(`Erro ao registar utilizador:`,e);let t=`Ocorreu um problema ao submeter a inscrição na base de dados central. Por favor, tente novamente.`;B(t),X(e=>({...e,3:t})),A?.(!1)}finally{V(!1)}}};return M.jsxDEV(`div`,{id:`auth-full-page`,className:`min-h-screen w-full overflow-x-clip bg-[#FFFFFF] text-[#1F1F1F] flex flex-col selection:bg-[#E05A4F] selection:text-white font-sans`,children:[M.jsxDEV(`style`,{children:`
        .sigre-register-scope {
          --coral: #E05A4F;
          --coral-dark: #C94237;
          --navy: #1F1F1F;
          --navy-soft: #383B42;
          --ink: #1F1F1F;
          --muted: #5F6368;
          --line: #E1E3E8;
          --line-dark: #C4C7C5;
          --surface: #FFFFFF;
          --soft: #F8F9FA;
          --soft-blue: #F3F5F8;
          --success: #1F1F1F;
          --warning: #383B42;
          --danger: #E05A4F;
          --shadow: none;
          --radius: 24px;
          width: min(100% - 32px, 760px);
          margin: 8px auto 48px;
          color: var(--ink);
          line-height: 1.4;
        }
        .sigre-register-scope .register-shell {
          display: block;
          overflow: visible;
          border: 1px solid var(--line);
          border-radius: var(--radius);
          background: var(--surface);
        }
        .sigre-register-scope .visual-panel {
          display: none;
        }
        .sigre-register-scope .visual-image {
          width: 100%;
          height: 100%;
          display: block;
          object-fit: cover;
          object-position: center;
          filter: saturate(0.82);
        }
        .sigre-register-scope .visual-cover {
          position: absolute;
          inset: 0;
          background: rgba(35, 37, 41, 0.62);
        }
        .sigre-register-scope .visual-copy {
          position: absolute;
          right: 42px;
          bottom: 42px;
          left: 42px;
          z-index: 1;
          max-width: 360px;
          color: #FFFFFF;
        }
        .sigre-register-scope .visual-label {
          display: inline-flex;
          margin-bottom: 16px;
          color: #F3F5F8;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.14em;
        }
        .sigre-register-scope .visual-copy h2 {
          margin: 0;
          font-size: clamp(28px, 3vw, 42px);
          font-weight: 700;
          line-height: 1.08;
          letter-spacing: 0;
        }
        .sigre-register-scope .visual-copy h2 span {
          color: #E05A4F;
        }
        .sigre-register-scope .visual-copy p {
          max-width: 300px;
          margin: 17px 0 0;
          color: #F3F5F8;
          font-size: 14px;
        }
        .sigre-register-scope .form-panel {
          min-width: 0;
          padding: 42px clamp(26px, 4vw, 58px) 30px;
          background: #ffffff;
        }
        .sigre-register-scope .form-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 24px;
        }
        .sigre-register-scope .eyebrow {
          display: block;
          margin-bottom: 9px;
          color: var(--coral-dark);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.13em;
        }
        .sigre-register-scope .form-header h1 {
          margin: 0;
          color: var(--navy);
          font-size: clamp(28px, 3vw, 36px);
          font-weight: 700;
          line-height: 1.08;
          letter-spacing: 0;
        }
        .sigre-register-scope .form-subtitle {
          max-width: 410px;
          margin: 10px 0 0;
          color: var(--muted);
          font-size: 14px;
        }
        .sigre-register-scope .step-count {
          flex: 0 0 auto;
          padding-top: 7px;
          color: var(--muted);
          font-size: 12px;
          white-space: nowrap;
        }
        .sigre-register-scope .step-count strong {
          color: var(--navy);
          font-weight: 700;
        }
        .sigre-register-scope .progress {
          margin: 31px 0 38px;
        }
        .sigre-register-scope .progress-list {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          padding: 0;
          margin: 0;
          list-style: none;
        }
        .sigre-register-scope .progress-step {
          position: relative;
          display: flex;
          align-items: center;
          gap: 9px;
          min-width: 0;
          padding-bottom: 14px;
          color: var(--muted);
        }
        .sigre-register-scope .progress-step::after {
          position: absolute;
          right: 0;
          bottom: 0;
          left: 0;
          height: 3px;
          border-radius: 20px;
          background: var(--line);
          content: "";
        }
        .sigre-register-scope .progress-step.is-active,
        .sigre-register-scope .progress-step.is-complete {
          color: var(--navy);
        }
        .sigre-register-scope .progress-step.is-active::after,
        .sigre-register-scope .progress-step.is-complete::after {
          background: var(--coral);
        }
        .sigre-register-scope .progress-dot {
          width: 27px;
          height: 27px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border: 1px solid var(--line-dark);
          border-radius: 50%;
          background: #ffffff;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .progress-step.is-active .progress-dot,
        .sigre-register-scope .progress-step.is-complete .progress-dot {
          border-color: var(--coral);
          background: var(--coral);
          color: #ffffff;
        }
        .sigre-register-scope .progress-copy {
          min-width: 0;
        }
        .sigre-register-scope .progress-copy strong,
        .sigre-register-scope .progress-copy small {
          display: block;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .sigre-register-scope .progress-copy strong {
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .progress-copy small {
          margin-top: 1px;
          font-size: 11px;
        }
        .sigre-register-scope .step-heading {
          display: flex;
          align-items: flex-start;
          gap: 13px;
          margin-bottom: 25px;
        }
        .sigre-register-scope .step-number {
          width: 32px;
          height: 32px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 9999px;
          background: rgba(247, 81, 66, 0.1);
          color: var(--coral-dark);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .step-heading h2 {
          margin: 0;
          color: var(--navy);
          font-size: 20px;
          font-weight: 700;
          line-height: 1.2;
        }
        .sigre-register-scope .step-heading p {
          margin: 5px 0 0;
          color: var(--muted);
          font-size: 13px;
        }
        .sigre-register-scope .field-group {
          min-width: 0;
          padding: 0;
          margin: 0;
          border: 0;
        }
        .sigre-register-scope .field-group + .field-group {
          padding-top: 28px;
          margin-top: 29px;
          border-top: 1px solid var(--line);
        }
        .sigre-register-scope .field-group legend {
          display: block;
          padding: 0;
          margin-bottom: 12px;
          color: var(--navy);
          font-size: 14px;
          font-weight: 700;
        }
        .sigre-register-scope .choice-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .sigre-register-scope .choice-grid--roles {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .sigre-register-scope .choice-card {
          position: relative;
          min-width: 0;
          min-height: 73px;
          display: flex;
          align-items: center;
          gap: 11px;
          padding: 12px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: #FFFFFF;
          color: var(--ink);
          text-align: left;
          cursor: pointer;
          transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
        }
        .sigre-register-scope .choice-card:hover:not(:disabled) {
          border-color: var(--coral);
          transform: translateY(-1px);
        }
        .sigre-register-scope .choice-card.is-selected {
          border-color: var(--navy);
          background: var(--navy);
          color: #FFFFFF;
        }
        .sigre-register-scope .choice-card:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .sigre-register-scope .choice-icon {
          width: 34px;
          height: 34px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 9999px;
          background: var(--soft-blue);
          color: var(--navy);
        }
        .sigre-register-scope .choice-card.is-selected .choice-icon {
          background: var(--coral);
          color: #FFFFFF;
        }
        .sigre-register-scope .choice-copy {
          min-width: 0;
          flex: 1 1 auto;
        }
        .sigre-register-scope .choice-copy strong,
        .sigre-register-scope .choice-copy small {
          display: block;
          overflow-wrap: break-word;
          white-space: normal;
        }
        .sigre-register-scope .choice-copy strong {
          font-size: 13px;
          font-weight: 700;
          line-height: 1.25;
        }
        .sigre-register-scope .choice-copy small {
          margin-top: 3px;
          color: var(--muted);
          font-size: 11px;
          line-height: 1.3;
        }
        .sigre-register-scope .choice-card.is-selected .choice-copy small {
          color: #F3F5F8;
        }
        .sigre-register-scope .choice-check {
          width: 20px;
          height: 20px;
          display: grid;
          place-items: center;
          margin-left: auto;
          flex: 0 0 auto;
          border: 1px solid var(--line);
          border-radius: 50%;
          color: transparent;
        }
        .sigre-register-scope .choice-card.is-selected .choice-check {
          border-color: #ffffff;
          color: #ffffff;
        }
        .sigre-register-scope .fields-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 18px 12px;
        }
        .sigre-register-scope .field--full {
          grid-column: 1 / -1;
        }
        .sigre-register-scope .field-label {
          display: flex;
          align-items: center;
          gap: 5px;
          margin-bottom: 7px;
          color: var(--navy);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .required-mark {
          color: var(--coral-dark);
        }
        .sigre-register-scope .control {
          position: relative;
          display: flex;
          align-items: center;
        }
        .sigre-register-scope .control > svg {
          position: absolute;
          left: 14px;
          z-index: 1;
          width: 18px;
          height: 18px;
          color: var(--muted);
          pointer-events: none;
        }
        .sigre-register-scope .control input,
        .sigre-register-scope .control select {
          width: 100%;
          height: 48px;
          border: 1px solid transparent;
          border-radius: 14px;
          outline: 0;
          background: var(--soft-blue);
          color: var(--ink);
          font-size: 13px;
          transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
        }
        .sigre-register-scope .control input {
          padding: 0 14px 0 44px;
        }
        .sigre-register-scope .control select {
          padding: 0 42px 0 44px;
          appearance: none;
          cursor: pointer;
        }
        .sigre-register-scope .control select:disabled {
          background: var(--soft);
          color: var(--muted);
          cursor: not-allowed;
        }
        .sigre-register-scope .control input::placeholder {
          color: var(--muted);
        }
        .sigre-register-scope .control input:focus,
        .sigre-register-scope .control select:focus {
          background: #FFFFFF;
          border-color: var(--coral);
          box-shadow: 0 0 0 3px rgba(247, 81, 66, 0.12);
        }
        .sigre-register-scope .control input.is-invalid,
        .sigre-register-scope .control select.is-invalid {
          border-color: var(--danger);
          box-shadow: 0 0 0 3px rgba(247, 81, 66, 0.14);
        }
        .sigre-register-scope .select-arrow {
          right: 14px;
          left: auto !important;
          color: var(--muted) !important;
        }
        .sigre-register-scope .password-control input {
          padding-right: 49px;
        }
        .sigre-register-scope .password-toggle {
          position: absolute;
          right: 7px;
          width: 34px;
          height: 34px;
          display: grid;
          place-items: center;
          border: 0;
          border-radius: 9999px;
          background: transparent;
          color: var(--muted);
          cursor: pointer;
        }
        .sigre-register-scope .password-toggle:hover {
          background: var(--surface);
          color: var(--navy);
        }
        .sigre-register-scope .field-message {
          display: none;
          margin: 6px 0 0;
          color: var(--danger);
          font-size: 11px;
        }
        .sigre-register-scope .field.has-error .field-message {
          display: block;
        }
        .sigre-register-scope .school-summary {
          padding: 17px;
          margin-top: 18px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--soft);
        }
        .sigre-register-scope .school-summary__head,
        .sigre-register-scope .school-summary__meta {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .sigre-register-scope .school-summary__head {
          justify-content: space-between;
          gap: 18px;
        }
        .sigre-register-scope .summary-code,
        .sigre-register-scope .summary-tag {
          display: inline-flex;
          align-items: center;
          min-height: 22px;
          padding: 0 10px;
          border-radius: 9999px;
          font-size: 11px;
          font-weight: 700;
        }
        .sigre-register-scope .summary-code {
          background: var(--navy);
          color: #FFFFFF;
        }
        .sigre-register-scope .summary-tag {
          margin-left: 4px;
          background: var(--soft-blue);
          color: var(--navy);
        }
        .sigre-register-scope .summary-status {
          color: var(--navy);
          font-size: 11px;
          font-weight: 700;
        }
        .sigre-register-scope .school-summary__name {
          margin-top: 12px;
          color: var(--navy);
          font-size: 14px;
          font-weight: 700;
        }
        .sigre-register-scope .school-summary__meta {
          flex-wrap: wrap;
          margin-top: 12px;
          color: var(--muted);
          font-size: 11px;
          gap: 14px;
        }
        .sigre-register-scope .school-summary__meta span {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .sigre-register-scope .school-summary__meta svg {
          width: 14px;
          height: 14px;
          color: var(--coral-dark);
        }
        .sigre-register-scope .notice {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          padding: 14px;
          margin-top: 19px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--soft);
        }
        .sigre-register-scope .notice > svg {
          width: 18px;
          height: 18px;
          flex: 0 0 auto;
          margin-top: 1px;
          color: var(--coral);
        }
        .sigre-register-scope .notice strong,
        .sigre-register-scope .notice span {
          display: block;
        }
        .sigre-register-scope .notice strong {
          color: var(--navy);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .notice span {
          margin-top: 3px;
          color: var(--muted);
          font-size: 11px;
        }
        .sigre-register-scope .terms-row {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          margin-top: 21px;
          color: var(--muted);
          font-size: 12px;
          cursor: pointer;
        }
        .sigre-register-scope .terms-row input {
          width: 17px;
          height: 17px;
          flex: 0 0 auto;
          margin: 1px 0 0;
          accent-color: var(--coral);
          cursor: pointer;
        }
        .sigre-register-scope .terms-row a {
          color: var(--coral-dark);
          text-decoration: underline;
          text-underline-offset: 2px;
        }
        .sigre-register-scope .terms-row.has-error {
          color: var(--danger);
        }
        .sigre-register-scope .step-error {
          padding: 12px 14px;
          margin-top: 20px;
          border: 1px solid rgba(247, 81, 66, 0.25);
          border-radius: 14px;
          background: rgba(247, 81, 66, 0.08);
          color: var(--danger);
          font-size: 12px;
          font-weight: 600;
        }
        .sigre-register-scope .form-actions {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          padding-top: 25px;
          margin-top: 30px;
          border-top: 1px solid var(--line);
        }
        .sigre-register-scope .button {
          min-height: 46px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 0 22px;
          border: 1px solid transparent;
          border-radius: 9999px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: transform 160ms ease, background 160ms ease, border-color 160ms ease, filter 160ms ease;
        }
        .sigre-register-scope .button svg {
          width: 18px;
          height: 18px;
        }
        .sigre-register-scope .button:hover:not(:disabled) {
          transform: translateY(-1px);
        }
        .sigre-register-scope .button:disabled {
          cursor: wait;
          opacity: 0.7;
          transform: none;
        }
        .sigre-register-scope .button-primary {
          background: var(--coral);
          color: #FFFFFF;
          box-shadow: 0 9px 18px rgba(247, 81, 66, 0.19);
        }
        .sigre-register-scope .button-primary:hover:not(:disabled) {
          filter: brightness(0.95);
        }
        .sigre-register-scope .button-secondary {
          border-color: transparent;
          background: var(--soft-blue);
          color: var(--navy);
        }
        .sigre-register-scope .button-secondary:hover:not(:disabled) {
          background: var(--line);
        }
        .sigre-register-scope .login-footer {
          margin: 24px 0 0;
          color: var(--muted);
          font-size: 12px;
          text-align: center;
        }
        .sigre-register-scope .login-footer button,
        .sigre-register-scope .login-footer a {
          color: var(--coral-dark);
          font-weight: 700;
          background: none;
          border: 0;
          padding: 0 4px;
          margin-left: 4px;
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          cursor: pointer;
        }
        .sigre-register-scope .success-state {
          padding: 48px 10px 24px;
          text-align: center;
        }
        .sigre-register-scope .success-icon {
          width: 62px;
          height: 62px;
          display: grid;
          place-items: center;
          margin: 0 auto 20px;
          border-radius: 50%;
          background: rgba(247, 81, 66, 0.1);
          color: var(--coral);
        }
        .sigre-register-scope .success-icon svg {
          width: 29px;
          height: 29px;
        }
        .sigre-register-scope .success-state h2 {
          margin: 0;
          color: var(--navy);
          font-size: 25px;
          font-weight: 700;
        }
        .sigre-register-scope .success-state p {
          max-width: 390px;
          margin: 10px auto 24px;
          color: var(--muted);
          font-size: 14px;
        }
        @media (max-width: 1000px) {
          .sigre-register-scope .register-shell {
            grid-template-columns: 1fr;
          }
          .sigre-register-scope .visual-panel {
            min-height: 300px;
            max-height: 360px;
          }
          .sigre-register-scope .visual-copy {
            right: 28px;
            bottom: 28px;
            left: 28px;
          }
          .sigre-register-scope .visual-copy h2 {
            font-size: 32px;
          }
          .sigre-register-scope .form-panel {
            padding: 38px clamp(24px, 5vw, 54px) 30px;
          }
        }
        @media (max-width: 767px) {
          .sigre-register-scope {
            width: 100%;
            margin-top: 0;
            margin-bottom: 24px;
          }
          .sigre-register-scope .register-shell {
            border: 0;
            border-radius: 0;
            box-shadow: none;
            background: #FFFFFF;
          }
          .sigre-register-scope .visual-panel {
            display: none;
          }
          .sigre-register-scope .visual-copy {
            right: 21px;
            bottom: 22px;
            left: 21px;
          }
          .sigre-register-scope .visual-label {
            margin-bottom: 10px;
            font-size: 11px;
          }
          .sigre-register-scope .visual-copy h2 {
            font-size: 28px;
          }
          .sigre-register-scope .visual-copy p {
            display: none;
          }
          .sigre-register-scope .form-panel {
            padding: 20px 16px 28px;
            background: #FFFFFF;
          }
          .sigre-register-scope .form-header {
            display: block;
          }
          .sigre-register-scope .step-count {
            padding-top: 10px;
          }
          .sigre-register-scope .progress {
            margin: 22px 0 26px;
          }
          .sigre-register-scope .progress-list {
            gap: 7px;
          }
          .sigre-register-scope .progress-step {
            justify-content: center;
          }
          .sigre-register-scope .progress-copy small {
            display: none;
          }
          .sigre-register-scope .progress-copy strong {
            font-size: 11px;
            white-space: normal;
            line-height: 1.2;
            text-align: left;
          }
          .sigre-register-scope .choice-grid,
          .sigre-register-scope .choice-grid--roles,
          .sigre-register-scope .fields-grid {
            grid-template-columns: 1fr;
          }
          .sigre-register-scope .field--full {
            grid-column: auto;
          }
          .sigre-register-scope .choice-card {
            min-height: 68px;
            border-radius: 16px;
            border-color: #E1E3E8;
          }
          .sigre-register-scope .control input,
          .sigre-register-scope .control select {
            min-height: 52px;
            height: auto;
            font-size: 16px;
            background: #FFFFFF;
            border: 1px solid #C4C7C5;
            border-radius: 10px;
            color: #1F1F1F;
          }
          .sigre-register-scope .control input:focus,
          .sigre-register-scope .control select:focus {
            background: #FFFFFF;
            border-color: #E05A4F;
            border-width: 2px;
            box-shadow: none;
          }
          .sigre-register-scope .password-toggle {
            width: 44px;
            height: 44px;
          }
          .sigre-register-scope .form-actions {
            flex-direction: column-reverse;
          }
          .sigre-register-scope .form-actions .button {
            width: 100%;
            min-height: 48px;
          }
          .sigre-register-scope .school-summary__head {
            align-items: flex-start;
            flex-direction: column;
            gap: 9px;
          }
        }
      `},void 0,!1,{fileName:P,lineNumber:2091,columnNumber:7},void 0),M.jsxDEV(`div`,{className:`w-full max-w-4xl mx-auto px-4 pt-4 pb-2 flex items-center justify-between gap-3`,children:[M.jsxDEV(`button`,{id:`auth-back-home-btn`,type:`button`,onClick:r,"aria-label":`Voltar`,className:`inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[#5F6368] hover:text-[#1F1F1F] transition-colors cursor-pointer px-2.5 py-2 min-h-[40px] -ml-2 rounded-full hover:bg-[#F3F5F8]`,children:[M.jsxDEV(le,{className:`w-4 h-4 shrink-0`},void 0,!1,{fileName:P,lineNumber:2900,columnNumber:11},void 0),M.jsxDEV(`span`,{children:`Voltar`},void 0,!1,{fileName:P,lineNumber:2901,columnNumber:11},void 0)]},void 0,!0,{fileName:P,lineNumber:2893,columnNumber:9},void 0),M.jsxDEV(`div`,{className:`inline-flex items-center rounded-full bg-[#F3F5F8] p-1`,children:[M.jsxDEV(`button`,{id:`tab-login-btn`,type:`button`,onClick:()=>cf(`login`),className:`text-[13px] font-semibold px-4 py-1.5 min-h-[34px] rounded-full transition-colors cursor-pointer whitespace-nowrap ${I===`login`?`bg-white text-[#1F1F1F] shadow-sm`:`text-[#5F6368] hover:text-[#1F1F1F]`}`,children:`Entrar`},void 0,!1,{fileName:P,lineNumber:2905,columnNumber:11},void 0),M.jsxDEV(`button`,{id:`tab-register-btn`,type:`button`,onClick:()=>cf(`register`),className:`text-[13px] font-semibold px-4 py-1.5 min-h-[34px] rounded-full transition-colors cursor-pointer whitespace-nowrap ${I===`register`?`bg-white text-[#1F1F1F] shadow-sm`:`text-[#5F6368] hover:text-[#1F1F1F]`}`,children:`Criar conta`},void 0,!1,{fileName:P,lineNumber:2917,columnNumber:11},void 0)]},void 0,!0,{fileName:P,lineNumber:2904,columnNumber:9},void 0)]},void 0,!0,{fileName:P,lineNumber:2892,columnNumber:7},void 0),I===`register`?M.jsxDEV(`main`,{className:`sigre-register-scope`,id:`auth-card-container`,children:[M.jsxDEV(`div`,{className:`flex flex-col items-center text-center pt-2 pb-5`,children:[M.jsxDEV(v,{size:40,flameColor:`#E05A4F`},void 0,!1,{fileName:P,lineNumber:2936,columnNumber:13},void 0),M.jsxDEV(`span`,{className:`mt-2 text-[22px] font-semibold tracking-[-0.02em] text-[#1F1F1F]`,children:`SIGRE`},void 0,!1,{fileName:P,lineNumber:2937,columnNumber:13},void 0)]},void 0,!0,{fileName:P,lineNumber:2935,columnNumber:11},void 0),M.jsxDEV(`section`,{className:`register-shell`,"aria-label":`Criação de conta SIGRE`,children:M.jsxDEV(`section`,{className:`form-panel`,id:`sigre-register-form-panel`,children:[M.jsxDEV(`div`,{className:`form-header`,children:[M.jsxDEV(`div`,{children:[M.jsxDEV(`span`,{className:`eyebrow`,children:`REGISTO INSTITUCIONAL`},void 0,!1,{fileName:P,lineNumber:2946,columnNumber:19},void 0),M.jsxDEV(`h1`,{children:`Crie a sua conta`},void 0,!1,{fileName:P,lineNumber:2947,columnNumber:19},void 0)]},void 0,!0,{fileName:P,lineNumber:2945,columnNumber:17},void 0),M.jsxDEV(`div`,{className:`step-count`,children:[`Passo `,M.jsxDEV(`strong`,{id:`currentStep`,children:J},void 0,!1,{fileName:P,lineNumber:2951,columnNumber:25},void 0),` de 3`]},void 0,!0,{fileName:P,lineNumber:2950,columnNumber:17},void 0)]},void 0,!0,{fileName:P,lineNumber:2944,columnNumber:15},void 0),M.jsxDEV(`nav`,{className:`progress`,"aria-label":`Progresso do registo`,children:M.jsxDEV(`ol`,{className:`progress-list`,children:[M.jsxDEV(`li`,{className:`progress-step ${J===1?`is-active`:``} ${J>1?`is-complete`:``}`,"data-progress":`1`,"aria-current":J===1?`step`:void 0,children:[M.jsxDEV(`span`,{className:`progress-dot`,children:`1`},void 0,!1,{fileName:P,lineNumber:2962,columnNumber:21},void 0),M.jsxDEV(`span`,{className:`progress-copy`,children:[M.jsxDEV(`strong`,{children:`Perfil`},void 0,!1,{fileName:P,lineNumber:2964,columnNumber:23},void 0),M.jsxDEV(`small`,{children:`Função`},void 0,!1,{fileName:P,lineNumber:2965,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:2963,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:2957,columnNumber:19},void 0),M.jsxDEV(`li`,{className:`progress-step ${J===2?`is-active`:``} ${J>2?`is-complete`:``}`,"data-progress":`2`,"aria-current":J===2?`step`:void 0,children:[M.jsxDEV(`span`,{className:`progress-dot`,children:`2`},void 0,!1,{fileName:P,lineNumber:2974,columnNumber:21},void 0),M.jsxDEV(`span`,{className:`progress-copy`,children:[M.jsxDEV(`strong`,{children:`Instituição`},void 0,!1,{fileName:P,lineNumber:2976,columnNumber:23},void 0),M.jsxDEV(`small`,{children:`Escola`},void 0,!1,{fileName:P,lineNumber:2977,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:2975,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:2969,columnNumber:19},void 0),M.jsxDEV(`li`,{className:`progress-step ${J===3?`is-active`:``}`,"data-progress":`3`,"aria-current":J===3?`step`:void 0,children:[M.jsxDEV(`span`,{className:`progress-dot`,children:`3`},void 0,!1,{fileName:P,lineNumber:2986,columnNumber:21},void 0),M.jsxDEV(`span`,{className:`progress-copy`,children:[M.jsxDEV(`strong`,{children:`Conta`},void 0,!1,{fileName:P,lineNumber:2988,columnNumber:23},void 0),M.jsxDEV(`small`,{children:`Dados pessoais`},void 0,!1,{fileName:P,lineNumber:2989,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:2987,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:2981,columnNumber:19},void 0)]},void 0,!0,{fileName:P,lineNumber:2956,columnNumber:17},void 0)},void 0,!1,{fileName:P,lineNumber:2955,columnNumber:15},void 0),!ea&&!dd&&M.jsxDEV(`div`,{className:`mb-5 flex flex-col gap-2`,children:M.jsxDEV(ii,{onClick:of,isLoading:nd,label:`Começar com o Google`,className:`w-full justify-center`},void 0,!1,{fileName:P,lineNumber:2997,columnNumber:19},void 0)},void 0,!1,{fileName:P,lineNumber:2996,columnNumber:17},void 0),cs&&!dd&&M.jsxDEV(`div`,{className:`notice`,style:{marginBottom:20,marginTop:0},children:[M.jsxDEV(y,{},void 0,!1,{fileName:P,lineNumber:3008,columnNumber:19},void 0),M.jsxDEV(`div`,{children:[M.jsxDEV(`strong`,{children:[`Conta Google verificada (`,ea&&na?.email?na.email:R,`)`]},void 0,!0,{fileName:P,lineNumber:3010,columnNumber:21},void 0),M.jsxDEV(`span`,{children:cs},void 0,!1,{fileName:P,lineNumber:3011,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:3009,columnNumber:19},void 0)]},void 0,!0,{fileName:P,lineNumber:3007,columnNumber:17},void 0),dd?M.jsxDEV(`div`,{className:`success-state`,id:`successState`,role:`status`,"aria-live":`polite`,children:[M.jsxDEV(`div`,{className:`success-icon`,children:M.jsxDEV(ce,{},void 0,!1,{fileName:P,lineNumber:3770,columnNumber:21},void 0)},void 0,!1,{fileName:P,lineNumber:3769,columnNumber:19},void 0),M.jsxDEV(`h2`,{children:`Pedido enviado`},void 0,!1,{fileName:P,lineNumber:3773,columnNumber:19},void 0),M.jsxDEV(`p`,{children:`Registo enviado à Direcção Municipal (${ln}) para validação.`},void 0,!1,{fileName:P,lineNumber:3775,columnNumber:19},void 0),M.jsxDEV(`div`,{style:{display:`flex`,justifyContent:`center`,gap:10,flexWrap:`wrap`},children:[M.jsxDEV(`button`,{className:`button button-secondary`,type:`button`,id:`editRegistration`,onClick:()=>{ef(!1),id(3)},children:`Voltar ao formulário`},void 0,!1,{fileName:P,lineNumber:3780,columnNumber:21},void 0),tf&&M.jsxDEV(`button`,{className:`button button-primary`,type:`button`,onClick:()=>n(tf),children:[`Acompanhar pedido`,M.jsxDEV(b,{},void 0,!1,{fileName:P,lineNumber:3799,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3793,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3779,columnNumber:19},void 0)]},void 0,!0,{fileName:P,lineNumber:3768,columnNumber:17},void 0):M.jsxDEV(`form`,{id:`signupForm`,onSubmit:tp,noValidate:!0,children:[J===1&&M.jsxDEV(`section`,{className:`form-step`,"data-step":`1`,"aria-labelledby":`step1-title`,children:[M.jsxDEV(`div`,{className:`step-heading`,children:[M.jsxDEV(`span`,{className:`step-number`,children:`01`},void 0,!1,{fileName:P,lineNumber:3022,columnNumber:25},void 0),M.jsxDEV(`div`,{children:M.jsxDEV(`h2`,{id:`step1-title`,children:`Defina o seu perfil`},void 0,!1,{fileName:P,lineNumber:3024,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3023,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3021,columnNumber:23},void 0),M.jsxDEV(`fieldset`,{className:`field-group`,children:[M.jsxDEV(`legend`,{children:`Âmbito institucional`},void 0,!1,{fileName:P,lineNumber:3029,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`choice-grid`,children:[M.jsxDEV(`button`,{type:`button`,className:`choice-card ${U===`escola`?`is-selected`:``}`,"data-choice-group":`scope`,"data-value":`escolar`,"aria-pressed":U===`escola`,onClick:()=>{nl(`escola`),lf(1)},children:[M.jsxDEV(`span`,{className:`choice-icon`,children:M.jsxDEV(_,{className:`w-[18px] h-[18px]`},void 0,!1,{fileName:P,lineNumber:3044,columnNumber:31},void 0)},void 0,!1,{fileName:P,lineNumber:3043,columnNumber:29},void 0),M.jsxDEV(`span`,{className:`choice-copy`,children:[M.jsxDEV(`strong`,{children:`Âmbito escolar`},void 0,!1,{fileName:P,lineNumber:3048,columnNumber:31},void 0),M.jsxDEV(`small`,{children:`Direção, coordenação e docência`},void 0,!1,{fileName:P,lineNumber:3049,columnNumber:31},void 0)]},void 0,!0,{fileName:P,lineNumber:3047,columnNumber:29},void 0),M.jsxDEV(`span`,{className:`choice-check`,children:M.jsxDEV(ce,{className:`w-[13px] h-[13px]`},void 0,!1,{fileName:P,lineNumber:3053,columnNumber:31},void 0)},void 0,!1,{fileName:P,lineNumber:3052,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:3032,columnNumber:27},void 0),M.jsxDEV(`button`,{type:`button`,className:`choice-card ${U===`administracao`?`is-selected`:``}`,"data-choice-group":`scope`,"data-value":`administracao`,"aria-pressed":U===`administracao`,onClick:()=>{nl(`administracao`),lf(1)},children:[M.jsxDEV(`span`,{className:`choice-icon`,children:M.jsxDEV(ri,{className:`w-[18px] h-[18px]`},void 0,!1,{fileName:P,lineNumber:3069,columnNumber:31},void 0)},void 0,!1,{fileName:P,lineNumber:3068,columnNumber:29},void 0),M.jsxDEV(`span`,{className:`choice-copy`,children:[M.jsxDEV(`strong`,{children:`Administração`},void 0,!1,{fileName:P,lineNumber:3073,columnNumber:31},void 0),M.jsxDEV(`small`,{children:`Gestão municipal e inspeção`},void 0,!1,{fileName:P,lineNumber:3074,columnNumber:31},void 0)]},void 0,!0,{fileName:P,lineNumber:3072,columnNumber:29},void 0),M.jsxDEV(`span`,{className:`choice-check`,children:M.jsxDEV(ce,{className:`w-[13px] h-[13px]`},void 0,!1,{fileName:P,lineNumber:3078,columnNumber:31},void 0)},void 0,!1,{fileName:P,lineNumber:3077,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:3057,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3031,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3028,columnNumber:23},void 0),M.jsxDEV(`fieldset`,{className:`field-group`,children:[M.jsxDEV(`legend`,{children:`Função na instituição`},void 0,!1,{fileName:P,lineNumber:3085,columnNumber:25},void 0),U===`escola`?M.jsxDEV(`div`,{className:`choice-grid choice-grid--roles`,children:[{id:`diretor_geral`,dataValue:`direcao`,title:`Director geral`,subtitle:`Gestão executiva da escola`,Icon:te},{id:`subdiretor_pedagogico`,dataValue:`pedagogico`,title:`Subdirector Pedagógico`,subtitle:`Coordenação e área pedagógica`,Icon:f},{id:`subdiretor_administrativo`,dataValue:`administracao`,title:`Director Administrativo`,subtitle:`Gestão administrativa e apoio`,Icon:y},{id:`professor`,dataValue:`docencia`,title:`Docência`,subtitle:`Professor ou professora`,Icon:rr},{id:`secretario_escolar`,dataValue:`secretaria`,title:`Secretaria`,subtitle:`Atendimento escolar`,Icon:a}].map(e=>{let t=ad&&W===e.id,n=e.Icon;return M.jsxDEV(`button`,{type:`button`,className:`choice-card ${t?`is-selected`:``}`,"data-choice-group":`role`,"data-value":e.dataValue,"aria-pressed":t,onClick:()=>{rl(e.id),od(!0),lf(1)},children:[M.jsxDEV(`span`,{className:`choice-icon`,children:M.jsxDEV(n,{className:`w-[18px] h-[18px]`},void 0,!1,{fileName:P,lineNumber:3143,columnNumber:37},void 0)},void 0,!1,{fileName:P,lineNumber:3142,columnNumber:35},void 0),M.jsxDEV(`span`,{className:`choice-copy`,children:[M.jsxDEV(`strong`,{children:e.title},void 0,!1,{fileName:P,lineNumber:3147,columnNumber:37},void 0),M.jsxDEV(`small`,{children:e.subtitle},void 0,!1,{fileName:P,lineNumber:3148,columnNumber:37},void 0)]},void 0,!0,{fileName:P,lineNumber:3146,columnNumber:35},void 0),M.jsxDEV(`span`,{className:`choice-check`,children:M.jsxDEV(ce,{className:`w-[13px] h-[13px]`},void 0,!1,{fileName:P,lineNumber:3152,columnNumber:37},void 0)},void 0,!1,{fileName:P,lineNumber:3151,columnNumber:35},void 0)]},e.id,!0,{fileName:P,lineNumber:3129,columnNumber:33},void 0)})},void 0,!1,{fileName:P,lineNumber:3088,columnNumber:27},void 0):M.jsxDEV(`div`,{className:`choice-grid choice-grid--roles`,children:F.map(e=>{let t=!!sl[e.id]?.occupied,n=ad&&G===e.id&&!t,r=e.icon;return M.jsxDEV(`button`,{type:`button`,disabled:t,className:`choice-card ${n?`is-selected`:``}`,"data-choice-group":`role`,"data-value":e.id,"aria-pressed":n,onClick:()=>{t||(il(e.id),od(!0),lf(1))},children:[M.jsxDEV(`span`,{className:`choice-icon`,children:M.jsxDEV(r,{className:`w-[18px] h-[18px]`},void 0,!1,{fileName:P,lineNumber:3182,columnNumber:37},void 0)},void 0,!1,{fileName:P,lineNumber:3181,columnNumber:35},void 0),M.jsxDEV(`span`,{className:`choice-copy`,children:[M.jsxDEV(`strong`,{children:e.badge},void 0,!1,{fileName:P,lineNumber:3186,columnNumber:37},void 0),M.jsxDEV(`small`,{children:t?`Cargo ocupado`:e.label},void 0,!1,{fileName:P,lineNumber:3187,columnNumber:37},void 0)]},void 0,!0,{fileName:P,lineNumber:3185,columnNumber:35},void 0),M.jsxDEV(`span`,{className:`choice-check`,children:M.jsxDEV(ce,{className:`w-[13px] h-[13px]`},void 0,!1,{fileName:P,lineNumber:3191,columnNumber:37},void 0)},void 0,!1,{fileName:P,lineNumber:3190,columnNumber:35},void 0)]},e.id,!0,{fileName:P,lineNumber:3166,columnNumber:33},void 0)})},void 0,!1,{fileName:P,lineNumber:3159,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3084,columnNumber:23},void 0),ud[1]&&M.jsxDEV(`p`,{className:`step-error`,"data-step-error":`1`,role:`alert`,children:ud[1]},void 0,!1,{fileName:P,lineNumber:3201,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`form-actions`,children:M.jsxDEV(`button`,{className:`button button-primary`,type:`button`,"data-next":!0,onClick:df,children:[`Continuar`,M.jsxDEV(b,{},void 0,!1,{fileName:P,lineNumber:3214,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3207,columnNumber:25},void 0)},void 0,!1,{fileName:P,lineNumber:3206,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3020,columnNumber:21},void 0),J===2&&M.jsxDEV(`section`,{className:`form-step`,"data-step":`2`,"aria-labelledby":`step2-title`,children:[M.jsxDEV(`div`,{className:`step-heading`,children:[M.jsxDEV(`span`,{className:`step-number`,children:`02`},void 0,!1,{fileName:P,lineNumber:3224,columnNumber:25},void 0),M.jsxDEV(`div`,{children:M.jsxDEV(`h2`,{id:`step2-title`,children:`Associe a sua instituição`},void 0,!1,{fileName:P,lineNumber:3226,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3225,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3223,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`fields-grid`,children:[M.jsxDEV(`div`,{className:`field field--full`,children:M.jsxDEV(s,{id:`municipality`,name:`municipality`,label:`Município / repartição`,value:Y,error:Z.municipality,leftIcon:M.jsxDEV(oe,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3238,columnNumber:39},void 0),options:[{value:``,label:`Selecione o município`},{value:`quessua`,label:`Quêssua (Malanje)`}],onChange:e=>{let t=e.target.value;if(sd(t),$(`municipality`),t){let e=sn.find(e=>e.toLowerCase().includes(t.toLowerCase()));ll(e||`Quêssua (Malanje)`)}}},void 0,!1,{fileName:P,lineNumber:3232,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3231,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`field field--full space-y-2.5`,children:[U===`escola`&&Y&&M.jsxDEV(c,{id:`school-search`,type:`text`,label:`Procurar escola ou código SIGE`,value:cd,leftIcon:M.jsxDEV(d,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3264,columnNumber:41},void 0),rightIcon:cd?M.jsxDEV(`button`,{type:`button`,onClick:()=>ld(``),className:`px-2.5 py-1 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-[12px] font-semibold cursor-pointer hover:bg-[#E8E8ED]`,children:`Limpar`},void 0,!1,{fileName:P,lineNumber:3267,columnNumber:35},void 0):void 0,onChange:e=>{let t=e.target.value;ld(t);let n=t.normalize(`NFD`).replace(/[\u0300-\u036f]/g,``).trim().toLowerCase();if(n){let e=L.filter(e=>{let t=ar(e);return`${e.name||``} ${t.codigoSIGE||e.codigoSIGE||``} ${e.directorName||``} ${e.location||``}`.normalize(`NFD`).replace(/[\u0300-\u036f]/g,``).toLowerCase().includes(n)});e.length>0&&!e.some(e=>e.id===K)&&(ul(e[0].id),ol(e[0].name),$(`school`))}}},void 0,!1,{fileName:P,lineNumber:3259,columnNumber:29},void 0),U===`escola`?M.jsxDEV(s,{id:`school`,name:`school`,label:`Unidade escolar`,disabled:!Y,error:Z.school,leftIcon:M.jsxDEV(S,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3310,columnNumber:41},void 0),value:Y?K:``,onChange:e=>{let t=e.target.value;ul(t),$(`school`);let n=L.find(e=>e.id===t);n&&ol(n.name)},options:Y?[{value:``,label:cd.trim()?`${rf.length} escola(s) encontrada(s) — selecione abaixo`:`Selecione a unidade escolar`},...rf.length>0?rf.map(e=>{let t=ar(e).codigoSIGE||e.codigoSIGE||`SIGE-ND`;return{value:e.id,label:`${e.name} (${t})`}}):[{value:``,disabled:!0,label:cd.trim()?`Nenhuma escola encontrada para "${cd}"`:`Nenhuma unidade escolar registada neste município`}]]:[{value:``,label:`Selecione primeiro o município`}]},void 0,!1,{fileName:P,lineNumber:3304,columnNumber:29},void 0):M.jsxDEV(s,{id:`school`,name:`school`,label:`Unidade institucional`,disabled:!Y,error:Z.school,leftIcon:M.jsxDEV(S,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3357,columnNumber:41},void 0),value:Y?`dme-quessua`:``,onChange:()=>$(`school`),options:Y?[{value:`dme-quessua`,label:`Direcção Municipal da Educação de Quêssua (DME)`}]:[{value:``,label:`Selecione primeiro o município`}]},void 0,!1,{fileName:P,lineNumber:3351,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:3257,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3230,columnNumber:23},void 0),U===`escola`&&Y&&K&&(()=>{let e=L.find(e=>e.id===K),t=e?ar(e):null,n=t?.codigoSIGE||e?.codigoSIGE||`SIGE-ND`,r=(t?.natureza||e?.natureza||`PÚBLICA`).toUpperCase(),i=e?.name||`Unidade Escolar Municipal`,a=`${t?.endereco?.municipio||`Quêssua`}, ${t?.endereco?.provincia||`Malanje`}`,o=e?.category||`Ensino primário`,s=e?.roomsCount||t?.infraestrutura?.totalSalas||10,c=e?.teachersCount||t?.pessoal?.totalDocentesProfessores||32;return M.jsxDEV(`div`,{className:`school-summary`,id:`schoolSummary`,children:[M.jsxDEV(`div`,{className:`school-summary__head`,children:[M.jsxDEV(`div`,{children:[M.jsxDEV(`span`,{className:`summary-code`,id:`summaryCode`,children:n},void 0,!1,{fileName:P,lineNumber:3390,columnNumber:33},void 0),M.jsxDEV(`span`,{className:`summary-tag`,id:`summaryType`,children:r},void 0,!1,{fileName:P,lineNumber:3393,columnNumber:33},void 0)]},void 0,!0,{fileName:P,lineNumber:3389,columnNumber:31},void 0),M.jsxDEV(`span`,{className:`summary-status`,children:`Dados encontrados`},void 0,!1,{fileName:P,lineNumber:3398,columnNumber:31},void 0)]},void 0,!0,{fileName:P,lineNumber:3388,columnNumber:29},void 0),M.jsxDEV(`div`,{className:`school-summary__name`,id:`summaryName`,children:i},void 0,!1,{fileName:P,lineNumber:3401,columnNumber:29},void 0),M.jsxDEV(`div`,{className:`school-summary__meta`,children:[M.jsxDEV(`span`,{children:[M.jsxDEV(oe,{},void 0,!1,{fileName:P,lineNumber:3407,columnNumber:33},void 0),M.jsxDEV(`span`,{id:`summaryLocation`,children:a},void 0,!1,{fileName:P,lineNumber:3408,columnNumber:33},void 0)]},void 0,!0,{fileName:P,lineNumber:3406,columnNumber:31},void 0),M.jsxDEV(`span`,{children:[M.jsxDEV(f,{},void 0,!1,{fileName:P,lineNumber:3412,columnNumber:33},void 0),M.jsxDEV(`span`,{id:`summaryStage`,children:o},void 0,!1,{fileName:P,lineNumber:3413,columnNumber:33},void 0)]},void 0,!0,{fileName:P,lineNumber:3411,columnNumber:31},void 0),M.jsxDEV(`span`,{children:[M.jsxDEV(oi,{},void 0,!1,{fileName:P,lineNumber:3417,columnNumber:33},void 0),M.jsxDEV(`span`,{id:`summaryRooms`,children:[s,` salas`]},void 0,!0,{fileName:P,lineNumber:3418,columnNumber:33},void 0)]},void 0,!0,{fileName:P,lineNumber:3416,columnNumber:31},void 0),M.jsxDEV(`span`,{children:[M.jsxDEV(w,{},void 0,!1,{fileName:P,lineNumber:3422,columnNumber:33},void 0),M.jsxDEV(`span`,{id:`summaryStaff`,children:[c,` docentes`]},void 0,!0,{fileName:P,lineNumber:3423,columnNumber:33},void 0)]},void 0,!0,{fileName:P,lineNumber:3421,columnNumber:31},void 0)]},void 0,!0,{fileName:P,lineNumber:3405,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:3387,columnNumber:27},void 0)})(),M.jsxDEV(`div`,{className:`notice`,children:[M.jsxDEV(y,{},void 0,!1,{fileName:P,lineNumber:3431,columnNumber:25},void 0),M.jsxDEV(`div`,{children:[M.jsxDEV(`strong`,{children:U===`escola`&&W!==`diretor_geral`?`Aprovação pela Direção da Escola`:`Aprovação pela Direcção Municipal`},void 0,!1,{fileName:P,lineNumber:3433,columnNumber:27},void 0),M.jsxDEV(`span`,{children:U===`escola`&&W!==`diretor_geral`?`Validado pela Direção da escola antes do primeiro acesso.`:`Validado pela Direcção Municipal antes do primeiro acesso.`},void 0,!1,{fileName:P,lineNumber:3438,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3432,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3430,columnNumber:23},void 0),ud[2]&&M.jsxDEV(`p`,{className:`step-error`,"data-step-error":`2`,role:`alert`,children:ud[2]},void 0,!1,{fileName:P,lineNumber:3447,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`form-actions`,children:[M.jsxDEV(`button`,{className:`button button-secondary`,type:`button`,"data-prev":!0,onClick:ep,children:[M.jsxDEV(le,{},void 0,!1,{fileName:P,lineNumber:3459,columnNumber:27},void 0),`Voltar`]},void 0,!0,{fileName:P,lineNumber:3453,columnNumber:25},void 0),M.jsxDEV(`button`,{className:`button button-primary`,type:`button`,"data-next":!0,onClick:df,children:[`Continuar`,M.jsxDEV(b,{},void 0,!1,{fileName:P,lineNumber:3470,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3463,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3452,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3222,columnNumber:21},void 0),J===3&&M.jsxDEV(`section`,{className:`form-step`,"data-step":`3`,"aria-labelledby":`step3-title`,children:[M.jsxDEV(`div`,{className:`step-heading`,children:[M.jsxDEV(`span`,{className:`step-number`,children:`03`},void 0,!1,{fileName:P,lineNumber:3480,columnNumber:25},void 0),M.jsxDEV(`div`,{children:M.jsxDEV(`h2`,{id:`step3-title`,children:`Dados pessoais e acesso`},void 0,!1,{fileName:P,lineNumber:3482,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3481,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3479,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`fields-grid`,children:[M.jsxDEV(`div`,{className:`field`,children:M.jsxDEV(c,{id:`bi`,name:`bi`,type:`text`,label:`N.º do Bilhete de Identidade`,maxLength:20,autoComplete:`off`,placeholder:`Ex.: 008892144AL012`,leftIcon:M.jsxDEV(p,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3496,columnNumber:39},void 0),error:Z.bi,value:q,onChange:e=>{dl(e.target.value),$(`bi`)}},void 0,!1,{fileName:P,lineNumber:3488,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3487,columnNumber:25},void 0),U===`escola`&&W===`professor`&&cu&&M.jsxDEV(`div`,{className:`col-span-full rounded-[16px] border border-[#E1E3E8] bg-[#F8F9FA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`,children:[M.jsxDEV(`div`,{className:`min-w-0 space-y-1`,children:[M.jsxDEV(`p`,{className:`text-xs font-semibold text-[#E05A4F]`,children:`Ficha docente encontrada (sem conta de acesso)`},void 0,!1,{fileName:P,lineNumber:3509,columnNumber:31},void 0),M.jsxDEV(`p`,{className:`text-sm font-semibold text-[#1F1F1F]`,children:[cu.name,cu.schoolName?` — ${cu.schoolName}`:``]},void 0,!0,{fileName:P,lineNumber:3512,columnNumber:31},void 0),M.jsxDEV(`p`,{className:`text-xs text-[#5F6368]`,children:`Este BI já foi registado pela escola sem login. Confirme abaixo para vincular a sua nova conta à mesma ficha (sem duplicar dados), sujeito a aprovação da Direcção.`},void 0,!1,{fileName:P,lineNumber:3516,columnNumber:31},void 0)]},void 0,!0,{fileName:P,lineNumber:3508,columnNumber:29},void 0),M.jsxDEV(`button`,{type:`button`,onClick:()=>du(e=>!e),className:`shrink-0 px-4 py-2 min-h-[44px] rounded-[12px] text-xs font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${uu?`bg-[#E05A4F] text-white hover:brightness-95 active:scale-[0.97]`:`bg-[#FFFFFF] text-[#1F1F1F] border border-[#E1E3E8] hover:bg-[#F3F5F8]`}`,children:uu?M.jsxDEV(M.Fragment,{children:[M.jsxDEV(ce,{className:`w-3.5 h-3.5`},void 0,!1,{fileName:P,lineNumber:3531,columnNumber:35},void 0),`Vínculo solicitado`]},void 0,!0,{fileName:P,lineNumber:3530,columnNumber:33},void 0):`Sim, é a minha ficha — vincular conta`},void 0,!1,{fileName:P,lineNumber:3520,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:3507,columnNumber:27},void 0),M.jsxDEV(`div`,{className:`field`,children:M.jsxDEV(c,{id:`phone`,name:`phone`,type:`tel`,inputMode:`tel`,autoComplete:`tel`,label:`Telefone / telemóvel`,placeholder:`9XX XXX XXX`,leftIcon:M.jsxDEV(o,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3550,columnNumber:39},void 0),error:Z.phone,value:eu,onChange:e=>{tu(e.target.value),$(`phone`)}},void 0,!1,{fileName:P,lineNumber:3542,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3541,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`field`,children:M.jsxDEV(c,{id:`firstName`,name:`firstName`,type:`text`,autoComplete:`given-name`,label:`Primeiro nome`,placeholder:`Ex.: Carlos`,leftIcon:M.jsxDEV(oa,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3568,columnNumber:39},void 0),error:Z.firstName,value:io,onChange:e=>{ao(e.target.value),$(`firstName`)}},void 0,!1,{fileName:P,lineNumber:3561,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3560,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`field`,children:M.jsxDEV(c,{id:`lastName`,name:`lastName`,type:`text`,autoComplete:`family-name`,label:`Sobrenome`,placeholder:`Ex.: Silva`,leftIcon:M.jsxDEV(oa,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3586,columnNumber:39},void 0),error:Z.lastName,value:oo,onChange:e=>{so(e.target.value),$(`lastName`)}},void 0,!1,{fileName:P,lineNumber:3579,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3578,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`field field--full`,children:M.jsxDEV(c,{id:`email`,name:`email`,type:`email`,autoComplete:`email`,label:`E-mail institucional`,placeholder:`seu.nome@sigre.edu.ao`,readOnly:ea,"aria-readonly":ea,leftIcon:M.jsxDEV(T,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3606,columnNumber:39},void 0),rightIcon:ea?M.jsxDEV(ui,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3609,columnNumber:33},void 0):void 0,error:Z.email,helperText:!Z.email&&ea?`Este endereço de e-mail foi autenticado pela sua conta Google e está bloqueado para esta inscrição.`:void 0,value:R,onChange:e=>{ea||(co(e.target.value),$(`email`))}},void 0,!1,{fileName:P,lineNumber:3597,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3596,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`field`,children:M.jsxDEV(c,{id:`password`,name:`password`,type:ia?`text`:`password`,minLength:6,autoComplete:`new-password`,label:`Palavra-passe`,placeholder:`Mínimo de 6 caracteres`,leftIcon:M.jsxDEV(ui,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3636,columnNumber:39},void 0),rightIcon:M.jsxDEV(`button`,{type:`button`,"aria-label":ia?`Ocultar palavra-passe`:`Mostrar palavra-passe`,title:ia?`Ocultar palavra-passe`:`Mostrar palavra-passe`,onClick:()=>aa(e=>!e),className:`min-w-[40px] min-h-[40px] flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer`,children:ia?M.jsxDEV(l,{className:`w-[17px] h-[17px]`},void 0,!1,{fileName:P,lineNumber:3645,columnNumber:49},void 0):M.jsxDEV(m,{className:`w-[17px] h-[17px]`},void 0,!1,{fileName:P,lineNumber:3645,columnNumber:92},void 0)},void 0,!1,{fileName:P,lineNumber:3638,columnNumber:31},void 0),error:Z.password,value:z,onChange:e=>{lo(e.target.value),$(`password`)}},void 0,!1,{fileName:P,lineNumber:3628,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3627,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`field`,children:M.jsxDEV(c,{id:`passwordConfirm`,name:`passwordConfirm`,type:ie?`text`:`password`,minLength:6,autoComplete:`new-password`,label:`Confirmar palavra-passe`,placeholder:`Repita a palavra-passe`,leftIcon:M.jsxDEV(ui,{className:`w-4 h-4 text-[#5F6368]`},void 0,!1,{fileName:P,lineNumber:3666,columnNumber:39},void 0),rightIcon:M.jsxDEV(`button`,{type:`button`,"aria-label":ie?`Ocultar palavra-passe`:`Mostrar palavra-passe`,title:ie?`Ocultar palavra-passe`:`Mostrar palavra-passe`,onClick:()=>sa(e=>!e),className:`min-w-[40px] min-h-[40px] flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer`,children:ie?M.jsxDEV(l,{className:`w-[17px] h-[17px]`},void 0,!1,{fileName:P,lineNumber:3675,columnNumber:56},void 0):M.jsxDEV(m,{className:`w-[17px] h-[17px]`},void 0,!1,{fileName:P,lineNumber:3675,columnNumber:99},void 0)},void 0,!1,{fileName:P,lineNumber:3668,columnNumber:31},void 0),error:Z.passwordConfirm,value:uo,onChange:e=>{es(e.target.value),$(`passwordConfirm`)}},void 0,!1,{fileName:P,lineNumber:3658,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3657,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3486,columnNumber:23},void 0),M.jsxDEV(`label`,{className:`terms-row ${Z.terms?`has-error`:``}`,id:`termsRow`,children:[M.jsxDEV(ue,{variant:`box-only`,id:`terms`,name:`terms`,checked:rs,onChange:e=>{is(e),$(`terms`)}},void 0,!1,{fileName:P,lineNumber:3692,columnNumber:25},void 0),M.jsxDEV(`span`,{children:[`Li e aceito os`,` `,M.jsxDEV(`a`,{href:`#/termos`,onClick:e=>{e.preventDefault(),window.dispatchEvent(new CustomEvent(`sigre-navigate-view`,{detail:{view:`termos`}}))},children:`Termos de Uso`},void 0,!1,{fileName:P,lineNumber:3705,columnNumber:27},void 0),` `,`e a`,` `,M.jsxDEV(`a`,{href:`#/privacidade`,onClick:e=>{e.preventDefault(),window.dispatchEvent(new CustomEvent(`sigre-navigate-view`,{detail:{view:`privacidade`}}))},children:`Política de Privacidade`},void 0,!1,{fileName:P,lineNumber:3715,columnNumber:27},void 0),`.`]},void 0,!0,{fileName:P,lineNumber:3703,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3688,columnNumber:23},void 0),(ud[3]||as)&&M.jsxDEV(`p`,{className:`step-error`,"data-step-error":`3`,role:`alert`,children:ud[3]||as},void 0,!1,{fileName:P,lineNumber:3729,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`form-actions`,children:[M.jsxDEV(`button`,{className:`button button-secondary`,type:`button`,"data-prev":!0,onClick:ep,children:[M.jsxDEV(le,{},void 0,!1,{fileName:P,lineNumber:3741,columnNumber:27},void 0),`Voltar`]},void 0,!0,{fileName:P,lineNumber:3735,columnNumber:25},void 0),M.jsxDEV(`button`,{className:`button button-primary`,type:`submit`,id:`submitButton`,disabled:us,children:us?M.jsxDEV(M.Fragment,{children:[M.jsxDEV(li,{className:`animate-spin`},void 0,!1,{fileName:P,lineNumber:3753,columnNumber:31},void 0),`A enviar...`]},void 0,!0,{fileName:P,lineNumber:3752,columnNumber:29},void 0):M.jsxDEV(M.Fragment,{children:[`Criar minha conta`,M.jsxDEV(b,{},void 0,!1,{fileName:P,lineNumber:3759,columnNumber:31},void 0)]},void 0,!0,{fileName:P,lineNumber:3757,columnNumber:29},void 0)},void 0,!1,{fileName:P,lineNumber:3745,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3734,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3478,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:3017,columnNumber:17},void 0),M.jsxDEV(`p`,{className:`login-footer`,children:[`Já possui cadastro?`,M.jsxDEV(`button`,{type:`button`,id:`switch-to-login-btn`,onClick:()=>cf(`login`),children:`Entrar na Central`},void 0,!1,{fileName:P,lineNumber:3808,columnNumber:17},void 0)]},void 0,!0,{fileName:P,lineNumber:3806,columnNumber:15},void 0)]},void 0,!0,{fileName:P,lineNumber:2943,columnNumber:13},void 0)},void 0,!1,{fileName:P,lineNumber:2942,columnNumber:11},void 0)]},void 0,!0,{fileName:P,lineNumber:2934,columnNumber:9},void 0):M.jsxDEV(`main`,{className:`flex-1 w-full bg-[#FFFFFF] px-5 sm:px-6 pt-4 pb-12 flex items-center justify-center`,children:M.jsxDEV(`div`,{id:`auth-card-container`,className:`w-full max-w-[420px] mx-auto flex flex-col justify-center bg-[#FFFFFF]`,children:[M.jsxDEV(`div`,{className:`flex flex-col items-center text-center mb-7`,children:[M.jsxDEV(`div`,{className:`w-16 h-16 rounded-[20px] bg-[#FDECEB]/60 flex items-center justify-center mb-3`,children:M.jsxDEV(v,{size:40,flameColor:`#E05A4F`},void 0,!1,{fileName:P,lineNumber:3829,columnNumber:17},void 0)},void 0,!1,{fileName:P,lineNumber:3828,columnNumber:15},void 0),M.jsxDEV(`span`,{className:`text-[24px] font-semibold tracking-[-0.025em] text-[#1F1F1F] leading-tight`,children:`SIGRE`},void 0,!1,{fileName:P,lineNumber:3831,columnNumber:15},void 0),M.jsxDEV(`span`,{className:`text-[13px] font-medium text-[#5F6368] mt-1`,children:`Sistema Integrado de Gestão Escolar`},void 0,!1,{fileName:P,lineNumber:3834,columnNumber:15},void 0)]},void 0,!0,{fileName:P,lineNumber:3827,columnNumber:13},void 0),M.jsxDEV(`div`,{children:ds?M.jsxDEV(`div`,{className:`max-w-[420px] mx-auto w-full space-y-5`,children:[M.jsxDEV(`div`,{children:[M.jsxDEV(`h2`,{className:`text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight`,children:`Redefinir palavra-passe`},void 0,!1,{fileName:P,lineNumber:3844,columnNumber:21},void 0),M.jsxDEV(`p`,{className:`text-xs text-[#6E6E73] mt-1`,children:`Confirme o seu e-mail e número de B.I.`},void 0,!1,{fileName:P,lineNumber:3847,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:3843,columnNumber:19},void 0),dc&&M.jsxDEV(`div`,{className:`p-3.5 rounded-[14px] bg-[#E05A4F]/10 border border-[#E05A4F]/20 text-[#E05A4F] text-xs font-semibold flex items-start gap-2.5`,children:[M.jsxDEV(h,{className:`w-4 h-4 text-[#E05A4F] shrink-0 mt-0.5`},void 0,!1,{fileName:P,lineNumber:3854,columnNumber:23},void 0),M.jsxDEV(`span`,{children:dc},void 0,!1,{fileName:P,lineNumber:3855,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3853,columnNumber:21},void 0),el?M.jsxDEV(`div`,{className:`p-4 rounded-[20px] bg-[#F8F9FA] border border-[#E8E8ED] text-[#232529] flex items-center gap-3`,children:[M.jsxDEV(O,{className:`w-5 h-5 text-[#232529] shrink-0`},void 0,!1,{fileName:P,lineNumber:3861,columnNumber:23},void 0),M.jsxDEV(`p`,{className:`text-xs font-semibold`,children:[`Palavra-passe actualizada com sucesso para `,M.jsxDEV(`span`,{className:`font-bold`,children:tc},void 0,!1,{fileName:P,lineNumber:3863,columnNumber:68},void 0),`. A redirecionar...`]},void 0,!0,{fileName:P,lineNumber:3862,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3860,columnNumber:21},void 0):M.jsxDEV(`form`,{onSubmit:async e=>{e.preventDefault(),H(null);let t=tc.trim().toLowerCase(),n=it(rc);if(!t||!t.includes(`@`))H(`Informe um endereço de e-mail válido.`);else if(t===`dmedoquessua@gmail.com`)H(`Por segurança, a palavra-passe da conta titular da Direcção Municipal só pode ser alterada dentro do painel autenticado.`);else if(!n||n.length<5)H(`Informe o número do Bilhete de Identidade (BI) associado à sua conta.`);else if(!ac||ac.length<6)H(`A nova palavra-passe deve ter no mínimo 6 caracteres.`);else if(ac!==sc)H(`As palavras-passe introduzidas não coincidem.`);else{uc(!0);try{let e=await ei(t,8e3);dn(e);let r=rn(t);if(r.wasDeletedByAdmin||un(t)){H(`Esta conta foi removida pela Administração e não pode ser recuperada.`);return}let i=[e.user,e.application,r.app,r.registeredUser,e.director,e.teacher,e.dmeStaff,r.director,r.teacher,r.dmeStaff].filter(Boolean);if(i.length===0){H(e.timedOut?`Ligação lenta ao servidor de contas. Tente novamente dentro de instantes.`:`Nenhuma conta foi encontrada para este endereço de e-mail.`);return}let a=i.map(e=>it(e?.biNumber||e?.biNif||e?.bi||e?.registrationData?.biNif||e?.registrationData?.bi)).filter(e=>e.length>=5);if(a.length===0){H(`Esta conta não possui número de BI registado na ficha para redefinição automática. Inicie sessão com Google ou solicite apoio à Direcção Municipal (DME).`);return}if(!a.includes(n)){H(`O número do BI informado não corresponde ao registo oficial desta conta. Verifique os caracteres e tente novamente.`);return}let o=on(t,ac).verifier||ot(t,ac),s=[],c=e.user||r.registeredUser;if(c)s.push(ti({...c,email:t,passwordVerifier:o}).catch(()=>{}));else{let i=e.application||r.app,a=i?.fullName||e.director?.name||e.teacher?.name||e.dmeStaff?.name||`Utilizador SIGRE`,c=String(a).trim().split(/\s+/).filter(Boolean),l=i?.scope===`administracao`||i?.type===`membro_dme`||!!(e.dmeStaff||r.dmeStaff),u=i?.type===`professor`||i?.schoolRole===`professor`||!!(e.teacher||r.teacher);s.push(ti({id:i?.userId||i?.id||`usr_${Date.now()}`,firstName:c[0]||`Utilizador`,lastName:c.slice(1).join(` `)||`Sigre`,email:t,role:l?`admin`:u?`professor`:`diretor`,scope:l?`administracao`:`escola`,schoolRole:l?void 0:i?.schoolRole||(u?`professor`:`diretor_geral`),adminRole:l?i?.adminRole:void 0,schoolName:i?.schoolName||e.director?.schoolName||e.teacher?.schoolName||``,schoolId:i?.schoolId,biNumber:n,status:i?.status===`aprovado`||i?.status===`homologado`?`ativo`:i?.status===`rejeitado`?`rejeitado`:`pendente`,passwordVerifier:o}).catch(()=>{}))}let l=e.application||r.app;l&&s.push(cr({...l,email:t,passwordVerifier:o}).catch(()=>{})),await Promise.race([Promise.allSettled(s),new Promise(e=>setTimeout(e,6e3))]),co(t),lo(ac),tl(!0),setTimeout(()=>{tl(!1),ec(!1),ic(``),oc(``),cc(``),B(null),ss(`Palavra-passe redefinida com sucesso! Já pode clicar em "Entrar no sistema".`)},1800)}catch{H(`Não foi possível concluir a redefinição agora. Tente novamente.`)}finally{uc(!1)}}},className:`space-y-3.5`,children:[M.jsxDEV(`div`,{children:[M.jsxDEV(`label`,{className:`block text-[12px] font-semibold text-[#383B42] mb-1.5`,children:`E-mail da conta`},void 0,!1,{fileName:P,lineNumber:3869,columnNumber:25},void 0),M.jsxDEV(`div`,{className:`relative`,children:[M.jsxDEV(`div`,{className:`absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6E6E73]`,children:M.jsxDEV(T,{className:`w-4 h-4`},void 0,!1,{fileName:P,lineNumber:3874,columnNumber:29},void 0)},void 0,!1,{fileName:P,lineNumber:3873,columnNumber:27},void 0),M.jsxDEV(`input`,{type:`email`,required:!0,value:tc,onChange:e=>nc(e.target.value),placeholder:`seu.email@gmail.com`,className:`w-full h-[52px] pl-10 pr-4 rounded-[12px] bg-[#FFFFFF] border border-[#C4C7C5] focus:border-2 focus:border-[#E05A4F] text-[16px] md:text-[15px] text-[#1F1F1F] placeholder:text-[#5F6368] outline-none transition-colors`},void 0,!1,{fileName:P,lineNumber:3876,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3872,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3868,columnNumber:23},void 0),M.jsxDEV(`div`,{children:[M.jsxDEV(`label`,{className:`block text-[12px] font-semibold text-[#383B42] mb-1.5`,children:`Número do Bilhete de Identidade (B.I.)`},void 0,!1,{fileName:P,lineNumber:3888,columnNumber:25},void 0),M.jsxDEV(`input`,{type:`text`,required:!0,value:rc,onChange:e=>ic(e.target.value.toUpperCase()),placeholder:`Ex: 001234567LA042`,className:`w-full min-h-[52px] md:min-h-0 md:h-[46px] px-4 rounded-[10px] md:rounded-[14px] bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] md:focus:border-0 md:focus:ring-2 md:focus:ring-[#E05A4F]/30 text-[16px] md:text-sm font-mono uppercase text-[#1F1F1F] md:text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all`},void 0,!1,{fileName:P,lineNumber:3891,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3887,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`grid grid-cols-1 sm:grid-cols-2 gap-3`,children:[M.jsxDEV(`div`,{children:[M.jsxDEV(`label`,{className:`block text-[12px] font-semibold text-[#383B42] mb-1.5`,children:`Nova palavra-passe`},void 0,!1,{fileName:P,lineNumber:3903,columnNumber:27},void 0),M.jsxDEV(`input`,{type:`password`,required:!0,minLength:6,value:ac,onChange:e=>oc(e.target.value),placeholder:`Mín. 6 caracteres`,className:`w-full min-h-[52px] md:min-h-0 md:h-[46px] px-3.5 rounded-[10px] md:rounded-[14px] bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] md:focus:border-0 md:focus:ring-2 md:focus:ring-[#E05A4F]/30 text-[16px] md:text-sm text-[#1F1F1F] md:text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all`},void 0,!1,{fileName:P,lineNumber:3906,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3902,columnNumber:25},void 0),M.jsxDEV(`div`,{children:[M.jsxDEV(`label`,{className:`block text-[12px] font-semibold text-[#383B42] mb-1.5`,children:`Confirmar palavra-passe`},void 0,!1,{fileName:P,lineNumber:3917,columnNumber:27},void 0),M.jsxDEV(`input`,{type:`password`,required:!0,minLength:6,value:sc,onChange:e=>cc(e.target.value),placeholder:`Repita a palavra-passe`,className:`w-full min-h-[52px] md:min-h-0 md:h-[46px] px-3.5 rounded-[10px] md:rounded-[14px] bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] md:focus:border-0 md:focus:ring-2 md:focus:ring-[#E05A4F]/30 text-[16px] md:text-sm text-[#1F1F1F] md:text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all`},void 0,!1,{fileName:P,lineNumber:3920,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:3916,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3901,columnNumber:23},void 0),M.jsxDEV(`button`,{type:`submit`,disabled:lc,className:`w-full min-h-[48px] h-[48px] rounded-full bg-[#E05A4F] hover:brightness-95 disabled:opacity-60 text-white font-bold text-sm tracking-wide transition-all cursor-pointer flex items-center justify-center gap-2`,children:[M.jsxDEV(`span`,{children:lc?`A validar...`:`Redefinir palavra-passe`},void 0,!1,{fileName:P,lineNumber:3937,columnNumber:25},void 0),!lc&&M.jsxDEV(rt,{className:`w-4 h-4`},void 0,!1,{fileName:P,lineNumber:3938,columnNumber:44},void 0)]},void 0,!0,{fileName:P,lineNumber:3932,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`text-center pt-1`,children:M.jsxDEV(`button`,{type:`button`,onClick:()=>{ec(!1),H(null)},className:`min-h-[44px] md:min-h-0 px-3 text-xs font-semibold text-[#6E6E73] hover:text-[#E05A4F] transition-colors cursor-pointer`,children:`← Voltar ao login`},void 0,!1,{fileName:P,lineNumber:3942,columnNumber:25},void 0)},void 0,!1,{fileName:P,lineNumber:3941,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3867,columnNumber:21},void 0)]},void 0,!0,{fileName:P,lineNumber:3842,columnNumber:17},void 0):M.jsxDEV(`div`,{className:`max-w-[420px] mx-auto w-full space-y-5`,children:[M.jsxDEV(`div`,{className:`text-center`,children:M.jsxDEV(`h1`,{className:`text-[20px] font-semibold text-[#1F1F1F] tracking-[-0.015em]`,children:`Iniciar sessão`},void 0,!1,{fileName:P,lineNumber:3962,columnNumber:21},void 0)},void 0,!1,{fileName:P,lineNumber:3961,columnNumber:19},void 0),as&&M.jsxDEV(`div`,{className:`p-3.5 rounded-[14px] bg-[#E05A4F]/10 border border-[#E05A4F]/20 text-[#E05A4F] text-xs font-medium flex items-center gap-2.5 animate-in fade-in`,children:[M.jsxDEV(h,{className:`w-4 h-4 text-[#E05A4F] shrink-0`},void 0,!1,{fileName:P,lineNumber:3970,columnNumber:23},void 0),M.jsxDEV(`span`,{children:as},void 0,!1,{fileName:P,lineNumber:3971,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3969,columnNumber:21},void 0),os&&M.jsxDEV(`div`,{className:`p-3.5 rounded-[14px] bg-[#F8F9FA] border border-[#E8E8ED] text-[#232529] text-xs font-medium flex items-center gap-2.5 animate-in fade-in`,children:[M.jsxDEV(O,{className:`w-4 h-4 text-[#383B42] shrink-0`},void 0,!1,{fileName:P,lineNumber:3976,columnNumber:23},void 0),M.jsxDEV(`span`,{children:os},void 0,!1,{fileName:P,lineNumber:3977,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3975,columnNumber:21},void 0),M.jsxDEV(`form`,{onSubmit:tp,className:`space-y-4`,children:[M.jsxDEV(`div`,{children:[M.jsxDEV(`label`,{className:`block text-[12px] font-semibold text-[#383B42] mb-1.5`,children:`E-mail Institucional`},void 0,!1,{fileName:P,lineNumber:3986,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`relative`,children:[M.jsxDEV(`div`,{className:`absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6E6E73]`,children:M.jsxDEV(T,{className:`w-4 h-4`},void 0,!1,{fileName:P,lineNumber:3991,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:3990,columnNumber:25},void 0),M.jsxDEV(`input`,{id:`login-email-input`,type:`email`,required:!0,value:R,onChange:e=>co(e.target.value),placeholder:`seu.email@gmail.com`,className:`w-full h-[52px] pl-10 pr-4 rounded-[12px] bg-[#FFFFFF] border border-[#C4C7C5] focus:border-2 focus:border-[#E05A4F] text-[16px] md:text-[15px] text-[#1F1F1F] placeholder:text-[#5F6368] outline-none transition-colors`},void 0,!1,{fileName:P,lineNumber:3993,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:3989,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3985,columnNumber:21},void 0),M.jsxDEV(`div`,{children:[M.jsxDEV(`div`,{className:`flex items-center justify-between mb-1.5`,children:[M.jsxDEV(`label`,{className:`block text-[12px] font-semibold text-[#383B42]`,children:`Palavra-passe`},void 0,!1,{fileName:P,lineNumber:4008,columnNumber:25},void 0),M.jsxDEV(`button`,{type:`button`,onClick:()=>ec(!0),className:`min-h-[44px] md:min-h-0 inline-flex items-center text-xs font-semibold text-[#E05A4F] hover:underline cursor-pointer`,children:`Esqueceu a palavra-passe?`},void 0,!1,{fileName:P,lineNumber:4011,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:4007,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`relative`,children:[M.jsxDEV(`div`,{className:`absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6E6E73]`,children:M.jsxDEV(ui,{className:`w-4 h-4`},void 0,!1,{fileName:P,lineNumber:4021,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:4020,columnNumber:25},void 0),M.jsxDEV(`input`,{id:`login-password-input`,type:ia?`text`:`password`,required:!0,value:z,onChange:e=>lo(e.target.value),placeholder:``,className:`w-full h-[52px] pl-10 pr-12 rounded-[12px] bg-[#FFFFFF] border border-[#C4C7C5] focus:border-2 focus:border-[#E05A4F] text-[16px] md:text-[15px] text-[#1F1F1F] placeholder:text-[#5F6368] outline-none transition-colors`},void 0,!1,{fileName:P,lineNumber:4023,columnNumber:25},void 0),M.jsxDEV(`button`,{type:`button`,onClick:()=>aa(e=>!e),"aria-label":ia?`Ocultar palavra-passe`:`Mostrar palavra-passe`,className:`absolute inset-y-0 right-0 pr-3.5 min-w-[44px] flex items-center justify-center text-[#6E6E73] hover:text-[#232529] cursor-pointer focus:outline-none`,children:ia?M.jsxDEV(l,{className:`w-4 h-4`},void 0,!1,{fileName:P,lineNumber:4038,columnNumber:43},void 0):M.jsxDEV(m,{className:`w-4 h-4 text-[#6E6E73]`},void 0,!1,{fileName:P,lineNumber:4038,columnNumber:76},void 0)},void 0,!1,{fileName:P,lineNumber:4032,columnNumber:25},void 0)]},void 0,!0,{fileName:P,lineNumber:4019,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:4006,columnNumber:21},void 0),M.jsxDEV(`div`,{className:`flex items-center pt-0.5`,children:M.jsxDEV(ue,{variant:`inline`,boxSize:`sm`,checked:ts,onChange:ns,label:M.jsxDEV(`span`,{className:`text-xs text-[#6E6E73] font-normal`,children:`Manter sessão iniciada neste dispositivo`},void 0,!1,{fileName:P,lineNumber:4051,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:4045,columnNumber:23},void 0)},void 0,!1,{fileName:P,lineNumber:4044,columnNumber:21},void 0),M.jsxDEV(`button`,{id:`submit-login-btn`,type:`submit`,disabled:us,className:`w-full min-h-[48px] h-[48px] sm:h-[50px] rounded-full bg-[#E05A4F] hover:brightness-95 text-white font-bold text-sm tracking-wide shadow-[0_6px_20px_rgba(247,81,66,0.25)] transition-all duration-200 cursor-pointer active:scale-[0.99] disabled:opacity-70 mt-1 flex items-center justify-center gap-2`,children:us?M.jsxDEV(M.Fragment,{children:[M.jsxDEV(li,{className:`w-4 h-4 animate-spin shrink-0`},void 0,!1,{fileName:P,lineNumber:4067,columnNumber:27},void 0),M.jsxDEV(`span`,{children:`A autenticar credenciais...`},void 0,!1,{fileName:P,lineNumber:4068,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:4066,columnNumber:25},void 0):M.jsxDEV(M.Fragment,{children:[M.jsxDEV(`span`,{children:`Entrar na Central`},void 0,!1,{fileName:P,lineNumber:4072,columnNumber:27},void 0),M.jsxDEV(rt,{className:`w-4 h-4`},void 0,!1,{fileName:P,lineNumber:4073,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:4071,columnNumber:25},void 0)},void 0,!1,{fileName:P,lineNumber:4059,columnNumber:21},void 0),ua?.supported&&eo&&M.jsxDEV(`button`,{id:`biometric-login-btn`,type:`button`,disabled:us||no,onClick:async()=>{B(null),ss(null),ro(!0),A?.(!0,`login`);try{let e=eo.email,t=eo.types[0]||(ua.hasFace&&!ua.hasFingerprint?`face`:ua.hasFingerprint?`fingerprint`:`platform`),r=await E(e,t);if(!r.ok){(r.errorCode===`key_invalidated`||r.errorCode===`key_missing`)&&to(ee()),r.errorCode!==`cancelled`&&B(r.errorMessage||`A biometria apresentada não corresponde à conta vinculada. Entre com a palavra-passe.`);return}try{await Promise.race([lt(!0),new Promise(e=>setTimeout(e,2500))])}catch{}let i=e===`dmedoquessua@gmail.com`;if(!i&&un(e)){B(`Esta conta foi removida pela Administração Municipal.`);return}let a=rn(e),o=tn(a.registeredUser?.id,e,a.registeredUser?.biNumber||a.app?.biNumber);if(!i&&o.status===`rejeitado`){B(`A sua conta encontra-se inactiva ou recusada pela Administração Municipal.`);return}let s=a.registeredUser||null;if(!s&&i)s={id:`admin-dme-quessua-master`,firstName:`Director Municipal`,lastName:`da Educação`,fullName:`Director Municipal da Educação de Quêssua`,email:`dmedoquessua@gmail.com`,role:`admin`,scope:`administracao`,adminRole:`diretor_municipal`,adminStaffRole:`diretor_municipal`,cargoTitle:`Director Municipal da Educação de Quêssua`,schoolName:`Direcção Municipal da Educação de Quêssua`,municipalityOrDepartment:`Quêssua`,titlePrefix:`Dr.`,greeting:`Olá Director Municipal`,status:`ativo`};else if(!s&&a.app){let t=a.app,n=t.scope===`administracao`||t.type===`membro_dme`||!!t.adminRole,r=(t.fullName||`Utilizador`).trim().split(/\s+/)[0]||`Utilizador`,i=(t.fullName||``).trim().split(/\s+/).slice(1).join(` `);s={id:t.id,firstName:r,lastName:i,fullName:t.fullName||e,email:e,role:n?`admin`:t.type===`professor`||t.schoolRole===`professor`?`professor`:`diretor`,scope:n?`administracao`:`escola`,schoolRole:n?void 0:t.schoolRole||(t.type===`professor`?`professor`:`diretor_geral`),adminRole:n?t.adminRole||`chefe_reparticao`:void 0,adminStaffRole:n?t.adminRole||`chefe_reparticao`:void 0,cargoTitle:t.roleRequested||`Quadro Institucional`,schoolName:n?`Direcção Municipal da Educação de Quêssua`:t.schoolName||`Unidade Escolar`,schoolId:n?void 0:t.schoolId,municipalityOrDepartment:t.municipality||`Quêssua`,greeting:`Olá ${r}`,phone:t.phone,biNumber:t.biNumber,status:o.status===`ativo`?`ativo`:`pendente`}}if(!s){co(e),B(`Não foi possível localizar os dados da conta localmente. Entre com a palavra-passe.`);return}n(ni(s))}finally{ro(!1),A?.(!1)}},className:`w-full min-h-[48px] h-[48px] rounded-full bg-[#F5F5F7] hover:bg-[#EBEBF0] border border-[#E5E5EA] text-[#232529] font-semibold text-sm transition-colors cursor-pointer active:scale-[0.99] disabled:opacity-70 flex items-center justify-center gap-2`,children:no?M.jsxDEV(M.Fragment,{children:[M.jsxDEV(li,{className:`w-4 h-4 animate-spin text-[#E05A4F] shrink-0`},void 0,!1,{fileName:P,lineNumber:4190,columnNumber:29},void 0),M.jsxDEV(`span`,{children:`A validar biometria...`},void 0,!1,{fileName:P,lineNumber:4191,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:4189,columnNumber:27},void 0):M.jsxDEV(M.Fragment,{children:[eo.types[0]===`face`||ua.hasFace&&!ua.hasFingerprint?M.jsxDEV(i,{className:`w-4 h-4 text-[#E05A4F] shrink-0`},void 0,!1,{fileName:P,lineNumber:4196,columnNumber:31},void 0):M.jsxDEV(g,{className:`w-4 h-4 text-[#E05A4F] shrink-0`},void 0,!1,{fileName:P,lineNumber:4198,columnNumber:31},void 0),M.jsxDEV(`span`,{className:`truncate`,children:[`Entrar com `,re(eo.types[0]||(ua.hasFace&&!ua.hasFingerprint?`face`:ua.hasFingerprint?`fingerprint`:`platform`))]},void 0,!0,{fileName:P,lineNumber:4200,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:4194,columnNumber:27},void 0)},void 0,!1,{fileName:P,lineNumber:4079,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`relative my-3`,children:[M.jsxDEV(`div`,{className:`absolute inset-0 flex items-center`,children:M.jsxDEV(`div`,{className:`w-full border-t border-[#E8E8ED]`},void 0,!1,{fileName:P,lineNumber:4211,columnNumber:25},void 0)},void 0,!1,{fileName:P,lineNumber:4210,columnNumber:23},void 0),M.jsxDEV(`div`,{className:`relative flex justify-center text-[11px]`,children:M.jsxDEV(`span`,{className:`bg-[#FFFFFF] px-2.5 text-[#6E6E73] font-semibold`,children:`ou continue com`},void 0,!1,{fileName:P,lineNumber:4214,columnNumber:25},void 0)},void 0,!1,{fileName:P,lineNumber:4213,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:4209,columnNumber:21},void 0),M.jsxDEV(`div`,{className:`w-full flex flex-col items-center gap-2`,children:[M.jsxDEV(ii,{onClick:of,isLoading:nd,label:`Continuar com o Google`,className:`w-full justify-center max-md:min-h-[48px]`},void 0,!1,{fileName:P,lineNumber:4221,columnNumber:23},void 0),M.jsxDEV(`p`,{className:`text-[11px] leading-snug text-center text-[#6E6E73] max-w-[320px]`,children:`Novos utilizadores serão encaminhados para completar o registo e aguardar homologação da DME.`},void 0,!1,{fileName:P,lineNumber:4227,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:4220,columnNumber:21},void 0),M.jsxDEV(`div`,{className:`text-center pt-2 text-xs text-[#6E6E73]`,children:[`Ainda não possui uma conta?`,` `,M.jsxDEV(`button`,{type:`button`,id:`switch-to-register-btn`,onClick:()=>cf(`register`),className:`min-h-[44px] md:min-h-0 inline-flex items-center px-1 font-bold text-[#E05A4F] hover:underline cursor-pointer`,children:`Crie a sua conta`},void 0,!1,{fileName:P,lineNumber:4235,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:4233,columnNumber:21},void 0),(u||k)&&M.jsxDEV(`div`,{className:`pt-3 flex flex-wrap items-center justify-center gap-2 border-t border-[#E1E3E8]`,children:[u&&M.jsxDEV(`button`,{type:`button`,id:`auth-public-quick-services-btn`,onClick:u,className:`min-h-[40px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1F1F1F] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer`,children:[M.jsxDEV(a,{className:`w-3.5 h-3.5 text-[#E05A4F]`},void 0,!1,{fileName:P,lineNumber:4254,columnNumber:29},void 0),M.jsxDEV(`span`,{children:`Serviços Rápidos`},void 0,!1,{fileName:P,lineNumber:4255,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:4248,columnNumber:27},void 0),k&&M.jsxDEV(`button`,{type:`button`,id:`auth-public-maps-btn`,onClick:k,className:`min-h-[40px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1F1F1F] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer`,children:[M.jsxDEV(oe,{className:`w-3.5 h-3.5 text-[#E05A4F]`},void 0,!1,{fileName:P,lineNumber:4265,columnNumber:29},void 0),M.jsxDEV(`span`,{children:`Mapa de Escolas`},void 0,!1,{fileName:P,lineNumber:4266,columnNumber:29},void 0)]},void 0,!0,{fileName:P,lineNumber:4259,columnNumber:27},void 0)]},void 0,!0,{fileName:P,lineNumber:4246,columnNumber:23},void 0)]},void 0,!0,{fileName:P,lineNumber:3982,columnNumber:19},void 0)]},void 0,!0,{fileName:P,lineNumber:3958,columnNumber:17},void 0)},void 0,!1,{fileName:P,lineNumber:3839,columnNumber:13},void 0)]},void 0,!0,{fileName:P,lineNumber:3822,columnNumber:11},void 0)},void 0,!1,{fileName:P,lineNumber:3821,columnNumber:9},void 0)]},void 0,!0,{fileName:P,lineNumber:2087,columnNumber:5},void 0)};export{I as AuthPage};