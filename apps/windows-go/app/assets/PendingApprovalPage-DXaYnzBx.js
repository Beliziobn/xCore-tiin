import{i as e}from"./rolldown-runtime-9C0vUP4u.js";import{o as t}from"./vendor-motion-CUqbG5K_.js";import{Ra as n,Vr as h,ca as m,qa as a,qr as o,ua as s}from"./index-BUSzJMpy.js";import{L,c,t as u,v as d}from"./authApprovalStorage-CktNLb7H.js";import{F,St as p}from"./firestoreSync-BdAfgni2.js";import{i}from"./apiAvailability-CX1JKJ2L.js";import{r}from"./vendor-react-CgSdQGRx.js";import{t as g}from"./SigreIcon-DpGxIlcw.js";var _=e(t(),1),v=r(),y=`/app/applet/src/components/SectionShader.tsx`,b=_.memo(({id:e=`headerShader`,variant:t=`coral`,className:n=``})=>{let h=_.useRef(null),m=_.useRef(null);_.useEffect(()=>{if(typeof window>`u`||window.matchMedia(`(prefers-reduced-motion: reduce)`).matches)return;let e=h.current?.parentElement,t=m.current;if(!e||!t)return;let n=null,a=0,o=0,s=null,L=()=>{s=null},c=()=>{s=e.getBoundingClientRect()},u=h=>{s||=e.getBoundingClientRect(),a=h.clientX-s.left,o=h.clientY-s.top,n===null&&(n=window.requestAnimationFrame(()=>{n=null,t&&(t.style.opacity=`1`,t.style.transform=`translate3d(${a-180}px, ${o-180}px, 0)`)}))},d=()=>{s=null,n!==null&&(cancelAnimationFrame(n),n=null),t&&(t.style.opacity=`0`)};return e.addEventListener(`pointerenter`,c,{passive:!0}),e.addEventListener(`pointermove`,u,{passive:!0}),e.addEventListener(`pointerleave`,d,{passive:!0}),window.addEventListener(`resize`,L,{passive:!0}),window.addEventListener(`scroll`,L,{passive:!0}),()=>{n!==null&&cancelAnimationFrame(n),e.removeEventListener(`pointerenter`,c),e.removeEventListener(`pointermove`,u),e.removeEventListener(`pointerleave`,d),window.removeEventListener(`resize`,L),window.removeEventListener(`scroll`,L)}},[t]);let a=t===`coral`?{backgroundImage:`radial-gradient(rgba(255, 255, 255, 0.22) 1px, transparent 1px), linear-gradient(135deg, #E05A4F 0%, #E05A4F 50%, #E05A4F 100%)`,backgroundSize:`24px 24px, 100% 100%`}:t===`amber`?{backgroundImage:`radial-gradient(rgba(71, 85, 105, 0.22) 1px, transparent 1px)`,backgroundSize:`24px 24px`}:{backgroundImage:`radial-gradient(rgba(71, 85, 105, 0.18) 1px, transparent 1px)`,backgroundSize:`24px 24px`},o=t===`coral`?`radial-gradient(circle, rgba(255,225,205,0.22) 0%, rgba(255,180,150,0.08) 50%, rgba(242,89,60,0) 70%)`:t===`amber`?`radial-gradient(circle, rgba(245,158,11,0.16) 0%, rgba(245,158,11,0.04) 55%, rgba(245,158,11,0) 70%)`:`radial-gradient(circle, rgba(247,81,66,0.11) 0%, rgba(247,81,66,0.03) 55%, rgba(247,81,66,0) 70%)`;return v.jsxDEV(`div`,{id:e,ref:h,className:`header-shader overflow-hidden ${n}`,style:a,"aria-hidden":`true`,children:v.jsxDEV(`div`,{ref:m,style:{position:`absolute`,top:0,left:0,width:360,height:360,borderRadius:`9999px`,background:o,opacity:0,transition:`opacity 220ms ease-out`,willChange:`transform, opacity`,pointerEvents:`none`}},void 0,!1,{fileName:y,lineNumber:118,columnNumber:7},void 0)},void 0,!1,{fileName:y,lineNumber:111,columnNumber:5},void 0)});b.displayName=`SectionShader`;var x=`/app/applet/src/components/pages/PendingApprovalPage.tsx`,S=({currentUser:e,onLogout:t,onApprovalConfirmed:r,showToast:y,onOpenSupport:S})=>{let[C,w]=_.useState(!1),[T,E]=_.useState(!1),[D,O]=_.useState(`há instantes`),[k,A]=_.useState(0),j=_.useMemo(()=>d().find(t=>t.userId===e.id||t.email&&e.email&&t.email.toLowerCase()===e.email.toLowerCase()),[e.id,e.email,k]),M=e.scope===`administracao`||j?.scope===`administracao`||j?.type===`membro_dme`,N=e.role===`professor`||e.schoolRole===`professor`||j?.type===`professor`,P=j?.schoolName||e.schoolName||`Complexo Escolar do Quêssua`,f=`Administrador Central (DME) — ${u}`,I=e.cargoTitle||j?.roleRequested||(N?`Professor(a) / Docente`:M?`Membro da Direção Municipal`:`Pessoal do Âmbito Escolar`),l=_.useRef(e);l.current=e;let R=_.useRef(r);R.current=r;let z=_.useRef(y);z.current=y;let B=_.useRef(f);return B.current=f,_.useEffect(()=>{let t=!0,n=!1,h=(e,h)=>{if(!t||n)return;n=!0;let m=l.current,a=e||B.current;z.current?.(`A sua conta foi homologada por ${a}! A carregar o seu ambiente de trabalho...`);let o={...m,status:`ativo`,approvedAt:h||m.approvedAt||new Date().toLocaleString(`pt-AO`),approvedBy:a};R.current(o)},m=()=>{if(!t||n)return!1;let e=l.current,m=c(e.id,e.email,e.biNumber);return m.status===`ativo`&&(h(m.app?.approvedBy,m.app?.approvedAt),!0)},a=async(e=!1)=>{try{if(m())return;let n=l.current,[,a]=await Promise.all([i()?L(!1).catch(()=>null):Promise.resolve(null),e?Promise.resolve(null):F(n.email||n.id).catch(()=>null)]);if(a&&(a.status===`ativo`||a.approvedAt)){h(a.approvedBy,a.approvedAt);return}t&&A(e=>e+1),m()}catch(e){console.error(`[PendingApproval] Erro ao verificar estado da candidatura:`,e)}},o=()=>{t&&A(e=>e+1),m()},s=e.email||e.id,u=p(s,e=>{e&&(e.status===`ativo`||e.approvedAt)&&h(e.approvedBy,e.approvedAt)},e=>{console.error(`[PendingApproval] Erro no listener onSnapshot do utilizador:`,e)});window.addEventListener(`sigre-data-synced`,o),m();let d=window.setInterval(()=>{n||typeof navigator<`u`&&navigator.onLine===!1||typeof document<`u`&&document.visibilityState!==`visible`||a(!1)},3e5);return()=>{t=!1,u(),window.clearInterval(d),window.removeEventListener(`sigre-data-synced`,o)}},[e.id,e.email,e.biNumber,e.status]),v.jsxDEV(`div`,{id:`pending-approval-view`,className:`w-full min-h-screen flex flex-col relative overflow-hidden text-[#232529]`,style:{backgroundImage:`
          radial-gradient(circle at 50% 15%, rgba(247, 81, 66, 0.05) 0%, transparent 60%),
          linear-gradient(to right, rgba(35, 37, 41, 0.025) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(35, 37, 41, 0.025) 1px, transparent 1px)
        `,backgroundSize:`100% 100%, 36px 36px, 36px 36px`,backgroundColor:`#F3F5F8`},children:[v.jsxDEV(b,{id:`pending-approval-shader`,variant:`amber`,className:`opacity-85 pointer-events-none`},void 0,!1,{fileName:x,lineNumber:221,columnNumber:7},void 0),v.jsxDEV(`style`,{children:`
        /* 1. Ponteiros do relógio: contínuo, suave e linear */
        @keyframes clockHandNormal {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes clockHourNormal {
          from { transform: rotate(45deg); }
          to { transform: rotate(405deg); }
        }

        .anim-clock-second {
          transform-origin: 50px 50px;
          animation: clockHandNormal 10s linear infinite;
        }
        .anim-clock-second.fast {
          animation: clockHandNormal 1.2s linear infinite;
        }

        .anim-clock-minute {
          transform-origin: 50px 50px;
          animation: clockHandNormal 60s linear infinite;
        }

        .anim-clock-hour {
          transform-origin: 50px 50px;
          animation: clockHourNormal 180s linear infinite;
        }

        /* 2. Halo & Micro-pulso sincronizados (2.8s - 3.2s) */
        @keyframes haloPulseAmber {
          0%, 100% {
            opacity: 0.15;
            transform: scale(0.96);
          }
          50% {
            opacity: 0.40;
            transform: scale(1.06);
          }
        }
        .anim-halo-pulse {
          animation: haloPulseAmber 3s ease-in-out infinite;
        }

        @keyframes clockMicroPulse {
          0%, 100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.04);
          }
        }
        .anim-clock-micropulse {
          animation: clockMicroPulse 3s ease-in-out infinite;
        }

        /* 3. Borda rotativa suave para estado "Em Análise" (Passo 2) */
        @keyframes stepRingRotate {
          0% {
            transform: rotate(0deg);
          }
          100% {
            transform: rotate(360deg);
          }
        }
        .anim-step-ring {
          animation: stepRingRotate 8s linear infinite;
        }

        /* 4. Preenchimento gradual da linha conectora (0.8s - 1.2s) */
        @keyframes fillConnector {
          0% {
            transform: scaleX(0);
          }
          100% {
            transform: scaleX(1);
          }
        }
        .anim-connector-fill {
          transform-origin: left center;
          animation: fillConnector 1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        @keyframes connectorBreathe {
          0%, 100% { opacity: 0.85; }
          50% { opacity: 1; filter: drop-shadow(0 0 3px rgba(245, 158, 11, 0.4)); }
        }
        .anim-connector-breathe {
          animation: connectorBreathe 2.8s ease-in-out infinite;
        }

        /* 5. Checkmark desenhado + pequeno bounce (0.5s) */
        @keyframes checkStrokeAnim {
          0% {
            stroke-dashoffset: 24;
            opacity: 0;
          }
          40% {
            opacity: 1;
          }
          100% {
            stroke-dashoffset: 0;
            opacity: 1;
          }
        }
        @keyframes checkScaleBounce {
          0% {
            transform: scale(0.85);
          }
          65% {
            transform: scale(1.14);
          }
          100% {
            transform: scale(1);
          }
        }
        .anim-check-draw {
          stroke-dasharray: 24;
          animation: checkStrokeAnim 0.6s ease-out forwards;
        }
        .anim-check-bounce {
          animation: checkScaleBounce 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }

        /* 6. Card de alerta: leve tremor sutil apenas 1-2 vezes ao carregar a página */
        @keyframes alertSubtleNudge {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-2.5px); }
          40% { transform: translateX(2.5px); }
          60% { transform: translateX(-1.5px); }
          80% { transform: translateX(1px); }
        }
        .anim-alert-nudge {
          animation: alertSubtleNudge 0.65s ease-in-out 2 0.8s;
        }

        /* 7. Sequência de orquestração ao carregar a página (Staggered Entrances) */
        @keyframes fadeInUpStagger {
          0% {
            opacity: 0;
            transform: translateY(12px);
          }
          100% {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .stagger-1 {
          animation: fadeInUpStagger 0.4s ease-out 0.1s both;
        }
        .stagger-2 {
          animation: fadeInUpStagger 0.5s ease-out 0.35s both;
        }
        .stagger-3 {
          animation: fadeInUpStagger 0.5s ease-out 0.65s both;
        }
        .stagger-4 {
          animation: fadeInUpStagger 0.5s ease-out 0.95s both;
        }
        .stagger-5 {
          animation: fadeInUpStagger 0.5s ease-out 1.2s both;
        }

        /* 8. Acessibilidade: Respeito a prefers-reduced-motion */
        @media (prefers-reduced-motion: reduce) {
          .anim-clock-second,
          .anim-clock-minute,
          .anim-clock-hour,
          .anim-halo-pulse,
          .anim-clock-micropulse,
          .anim-step-ring,
          .anim-connector-fill,
          .anim-connector-breathe,
          .anim-check-draw,
          .anim-check-bounce,
          .anim-alert-nudge,
          .stagger-1,
          .stagger-2,
          .stagger-3,
          .stagger-4,
          .stagger-5 {
            animation: none !important;
            transform: none !important;
            transition: none !important;
            opacity: 1 !important;
            stroke-dashoffset: 0 !important;
          }
        }
      `},void 0,!1,{fileName:x,lineNumber:228,columnNumber:7},void 0),v.jsxDEV(`main`,{className:`flex-1 w-full max-w-2xl mx-auto px-4 sm:px-8 py-8 sm:py-12 flex flex-col items-center relative z-10`,children:[v.jsxDEV(`div`,{className:`text-center flex flex-col items-center w-full mb-8 stagger-1`,children:[v.jsxDEV(`div`,{className:`relative mb-5 flex items-center justify-center`,children:v.jsxDEV(`div`,{className:`relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#FFFFFF] border-2 border-[#E8E8ED] shadow-[var(--shadow-soft-card)] flex items-center justify-center anim-clock-micropulse transition-transform`,children:v.jsxDEV(`svg`,{viewBox:`0 0 100 100`,className:`w-12 h-12 sm:w-15 sm:h-15`,role:`img`,"aria-label":`Relógio indicativo de análise contínua`,children:[[0,30,60,90,120,150,180,210,240,270,300,330].map(e=>v.jsxDEV(`line`,{x1:`50`,y1:`8`,x2:`50`,y2:e%90==0?`14`:`11`,stroke:e%90==0?`#232529`:`#6E6E73`,strokeWidth:e%90==0?`2.5`:`1.5`,strokeLinecap:`round`,transform:`rotate(${e}, 50, 50)`},e,!1,{fileName:x,lineNumber:435,columnNumber:19},void 0)),v.jsxDEV(`line`,{x1:`50`,y1:`50`,x2:`50`,y2:`28`,stroke:`#232529`,strokeWidth:`3.2`,strokeLinecap:`round`,className:`anim-clock-hour`},void 0,!1,{fileName:x,lineNumber:448,columnNumber:17},void 0),v.jsxDEV(`line`,{x1:`50`,y1:`50`,x2:`50`,y2:`19`,stroke:`#383B42`,strokeWidth:`2.4`,strokeLinecap:`round`,className:`anim-clock-minute`},void 0,!1,{fileName:x,lineNumber:459,columnNumber:17},void 0),v.jsxDEV(`line`,{x1:`50`,y1:`54`,x2:`50`,y2:`14`,stroke:`#E05A4F`,strokeWidth:`1.6`,strokeLinecap:`round`,className:`anim-clock-second ${T?`fast`:``}`},void 0,!1,{fileName:x,lineNumber:470,columnNumber:17},void 0),v.jsxDEV(`circle`,{cx:`50`,cy:`50`,r:`3.8`,fill:`#232529`},void 0,!1,{fileName:x,lineNumber:481,columnNumber:17},void 0),v.jsxDEV(`circle`,{cx:`50`,cy:`50`,r:`1.5`,fill:`#FFFFFF`},void 0,!1,{fileName:x,lineNumber:482,columnNumber:17},void 0)]},void 0,!0,{fileName:x,lineNumber:428,columnNumber:15},void 0)},void 0,!1,{fileName:x,lineNumber:425,columnNumber:13},void 0)},void 0,!1,{fileName:x,lineNumber:424,columnNumber:11},void 0),v.jsxDEV(`h1`,{className:`text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight stagger-2`,children:`Aguardando homologação`},void 0,!1,{fileName:x,lineNumber:488,columnNumber:11},void 0),v.jsxDEV(`p`,{className:`text-sm text-[#6E6E73] mt-1 max-w-lg font-normal stagger-2`,children:`A sua conta será activada após validação da Direcção Municipal.`},void 0,!1,{fileName:x,lineNumber:491,columnNumber:11},void 0)]},void 0,!0,{fileName:x,lineNumber:422,columnNumber:9},void 0),v.jsxDEV(`div`,{className:`w-full max-w-md mx-auto my-6 sm:my-8 py-2 stagger-3`,children:v.jsxDEV(`div`,{className:`flex items-center justify-between relative`,children:[v.jsxDEV(`div`,{className:`absolute top-5 left-[15%] right-[50%] -translate-y-1/2 h-1 bg-[#E8E8ED] z-0 overflow-hidden rounded-full`,children:v.jsxDEV(`div`,{className:`h-full bg-[#E05A4F] anim-connector-fill w-full`},void 0,!1,{fileName:x,lineNumber:501,columnNumber:15},void 0)},void 0,!1,{fileName:x,lineNumber:500,columnNumber:13},void 0),v.jsxDEV(`div`,{className:`absolute top-5 left-[50%] right-[15%] -translate-y-1/2 h-1 bg-[#E8E8ED] z-0 rounded-full`},void 0,!1,{fileName:x,lineNumber:505,columnNumber:13},void 0),v.jsxDEV(`div`,{className:`flex flex-col items-center relative z-10 w-20 sm:w-24`,children:[v.jsxDEV(`div`,{className:`w-10 h-10 rounded-full bg-[#E05A4F] text-white flex items-center justify-center shadow-xs anim-check-bounce`,children:v.jsxDEV(g,{name:`check`,size:20,filled:!0,className:`text-white`},void 0,!1,{fileName:x,lineNumber:510,columnNumber:17},void 0)},void 0,!1,{fileName:x,lineNumber:509,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`text-xs font-bold text-[#232529] mt-2`,children:`1. Registo`},void 0,!1,{fileName:x,lineNumber:512,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`text-[11px] text-[#383B42] font-semibold`,children:`concluído`},void 0,!1,{fileName:x,lineNumber:513,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:508,columnNumber:13},void 0),v.jsxDEV(`div`,{className:`flex flex-col items-center relative z-10 w-20 sm:w-24`,children:[v.jsxDEV(`div`,{className:`relative w-10 h-10 flex items-center justify-center`,children:[v.jsxDEV(`svg`,{className:`absolute -inset-1.5 w-[52px] h-[52px] pointer-events-none anim-step-ring`,viewBox:`0 0 48 48`,"aria-hidden":`true`,children:v.jsxDEV(`circle`,{cx:`24`,cy:`24`,r:`21`,fill:`none`,stroke:`#232529`,strokeWidth:`2`,strokeDasharray:`6 4`,strokeLinecap:`round`},void 0,!1,{fileName:x,lineNumber:520,columnNumber:19},void 0)},void 0,!1,{fileName:x,lineNumber:519,columnNumber:17},void 0),v.jsxDEV(`div`,{className:`w-10 h-10 rounded-full bg-[#F3F5F8] text-[#E05A4F] flex items-center justify-center shadow-md ring-4 ring-[#E8E8ED] relative z-10`,children:v.jsxDEV(n,{className:`w-4 h-4 animate-spin text-[#E05A4F]`},void 0,!1,{fileName:x,lineNumber:533,columnNumber:19},void 0)},void 0,!1,{fileName:x,lineNumber:532,columnNumber:17},void 0)]},void 0,!0,{fileName:x,lineNumber:518,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`text-xs font-bold text-[#232529] mt-2`,children:`2. Validação`},void 0,!1,{fileName:x,lineNumber:537,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`text-[11px] text-[#383B42] font-semibold`,children:`em análise`},void 0,!1,{fileName:x,lineNumber:538,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:517,columnNumber:13},void 0),v.jsxDEV(`div`,{className:`flex flex-col items-center relative z-10 w-20 sm:w-24 opacity-60`,children:[v.jsxDEV(`div`,{className:`w-10 h-10 rounded-full bg-[#FFFFFF] text-[#6E6E73] border-2 border-[#E8E8ED] flex items-center justify-center font-bold text-xs`,children:`3`},void 0,!1,{fileName:x,lineNumber:543,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`text-xs font-medium text-[#6E6E73] mt-2`,children:`3. Acesso`},void 0,!1,{fileName:x,lineNumber:546,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`text-[11px] text-[#6E6E73] font-normal`,children:`pendente`},void 0,!1,{fileName:x,lineNumber:547,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:542,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:498,columnNumber:11},void 0)},void 0,!1,{fileName:x,lineNumber:497,columnNumber:9},void 0),v.jsxDEV(`div`,{className:`w-full bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 my-4 space-y-1.5 stagger-4`,children:[v.jsxDEV(`div`,{className:`flex items-center gap-2`,children:[v.jsxDEV(`div`,{className:`anim-alert-nudge`,children:v.jsxDEV(h,{className:`w-4 h-4 text-[#E05A4F] shrink-0`},void 0,!1,{fileName:x,lineNumber:556,columnNumber:15},void 0)},void 0,!1,{fileName:x,lineNumber:555,columnNumber:13},void 0),v.jsxDEV(`h2`,{className:`text-sm font-bold text-[#232529]`,children:M?`Inscrição da Direcção Municipal — ${I}`:j?.type===`diretor`||e.schoolRole===`diretor_geral`?`Candidatura de Direcção Geral Escolar`:`Inscrição Escolar — ${I}`},void 0,!1,{fileName:x,lineNumber:558,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:554,columnNumber:11},void 0),v.jsxDEV(`div`,{className:`pl-6 space-y-1`,children:v.jsxDEV(`p`,{className:`text-xs text-[#383B42] leading-relaxed font-normal pt-1`,children:[`Ficha enviada para homologação oficial na fila da`,` `,v.jsxDEV(`strong`,{className:`text-[#232529]`,children:f},void 0,!1,{fileName:x,lineNumber:569,columnNumber:15},void 0),` (`,u,`).`]},void 0,!0,{fileName:x,lineNumber:567,columnNumber:13},void 0)},void 0,!1,{fileName:x,lineNumber:566,columnNumber:11},void 0)]},void 0,!0,{fileName:x,lineNumber:553,columnNumber:9},void 0),v.jsxDEV(`div`,{className:`w-full bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 my-4 space-y-4 stagger-5`,children:[v.jsxDEV(`div`,{className:`flex items-center justify-between border-b border-[#E8E8ED] pb-2.5`,children:[v.jsxDEV(`h3`,{className:`text-xs font-semibold text-[#6E6E73]`,children:`Resumo da sua solicitação`},void 0,!1,{fileName:x,lineNumber:577,columnNumber:13},void 0),v.jsxDEV(`span`,{className:`text-[11px] font-semibold text-[#6E6E73] font-mono tabular-nums`,children:[`Processo #`,e.id.slice(-6).toUpperCase()]},void 0,!0,{fileName:x,lineNumber:580,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:576,columnNumber:11},void 0),v.jsxDEV(`div`,{className:`flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1`,children:[v.jsxDEV(`div`,{className:`flex items-center gap-3.5`,children:[v.jsxDEV(`div`,{className:`w-12 h-12 rounded-full bg-[#E05A4F] text-white flex items-center justify-center font-bold text-sm shrink-0`,children:[e.firstName.charAt(0),e.lastName.charAt(0)]},void 0,!0,{fileName:x,lineNumber:588,columnNumber:15},void 0),v.jsxDEV(`div`,{children:[v.jsxDEV(`h4`,{className:`text-base font-bold text-[#232529] leading-tight`,children:[e.firstName,` `,e.lastName]},void 0,!0,{fileName:x,lineNumber:592,columnNumber:17},void 0),v.jsxDEV(`span`,{className:`text-xs text-[#6E6E73]`,children:e.email},void 0,!1,{fileName:x,lineNumber:595,columnNumber:17},void 0)]},void 0,!0,{fileName:x,lineNumber:591,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:587,columnNumber:13},void 0),v.jsxDEV(`span`,{className:`self-start sm:self-auto text-xs font-semibold px-3.5 py-1.5 bg-[#F3F5F8] text-[#383B42] rounded-full`,children:I},void 0,!1,{fileName:x,lineNumber:599,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:586,columnNumber:11},void 0),v.jsxDEV(`div`,{className:`grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-6 pt-3 pb-1 border-t border-[#E8E8ED] text-xs`,children:[v.jsxDEV(`div`,{children:[v.jsxDEV(`span`,{className:`text-[#6E6E73] block text-[11px] font-medium`,children:M?`Órgão / Repartição Municipal`:`Unidade Escolar Seleccionada`},void 0,!1,{fileName:x,lineNumber:607,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`font-semibold text-[#232529] flex items-center gap-1.5 mt-1 text-sm`,children:[v.jsxDEV(a,{className:`w-4 h-4 text-[#6E6E73] shrink-0`},void 0,!1,{fileName:x,lineNumber:611,columnNumber:17},void 0),P]},void 0,!0,{fileName:x,lineNumber:610,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:606,columnNumber:13},void 0),v.jsxDEV(`div`,{children:[v.jsxDEV(`span`,{className:`text-[#6E6E73] block text-[11px] font-medium`,children:`Responsável pela Homologação`},void 0,!1,{fileName:x,lineNumber:617,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`font-semibold text-[#232529] mt-1 text-sm block break-words`,children:`Administrador Central (DME), ${u}`},void 0,!1,{fileName:x,lineNumber:620,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:616,columnNumber:13},void 0),v.jsxDEV(`div`,{children:[v.jsxDEV(`span`,{className:`text-[#6E6E73] block text-[11px] font-medium`,children:`Bilhete de Identidade (B.I.)`},void 0,!1,{fileName:x,lineNumber:626,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`font-mono font-semibold text-[#232529] mt-1 text-sm block`,children:e.biNumber||`—`},void 0,!1,{fileName:x,lineNumber:629,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:625,columnNumber:13},void 0),v.jsxDEV(`div`,{children:[v.jsxDEV(`span`,{className:`text-[#6E6E73] block text-[11px] font-medium`,children:`Contacto Telefónico`},void 0,!1,{fileName:x,lineNumber:635,columnNumber:15},void 0),v.jsxDEV(`span`,{className:`font-semibold text-[#383B42] mt-1 text-sm block tabular-nums`,children:e.phone||`—`},void 0,!1,{fileName:x,lineNumber:638,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:634,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:605,columnNumber:11},void 0),e.isPreRegistered&&v.jsxDEV(`div`,{className:`flex items-center gap-2 text-xs font-medium text-[#232529] bg-[#F3F5F8] px-3.5 py-2.5 rounded-[14px]`,children:[v.jsxDEV(a,{className:`w-4 h-4 text-[#E05A4F] shrink-0`},void 0,!1,{fileName:x,lineNumber:646,columnNumber:15},void 0),v.jsxDEV(`span`,{children:`Pré-registado nos dados da escola.`},void 0,!1,{fileName:x,lineNumber:647,columnNumber:15},void 0)]},void 0,!0,{fileName:x,lineNumber:645,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:575,columnNumber:9},void 0),v.jsxDEV(`div`,{className:`w-full pt-3 space-y-3 stagger-5`,children:v.jsxDEV(`div`,{className:`flex flex-col sm:flex-row items-center gap-3.5`,children:v.jsxDEV(`button`,{id:`btn-verificar-estado`,type:`button`,onClick:async()=>{if(!C){w(!0),E(!0);try{await L(!0)}catch(e){console.error(`[PendingApproval] Erro ao sincronizar estado da candidatura:`,e)}setTimeout(()=>{E(!1),w(!1),O(new Date().toLocaleTimeString(`pt-AO`,{hour:`2-digit`,minute:`2-digit`}));let t=c(e.id,e.email,e.biNumber);t.status===`ativo`?(y?.(`Parabéns! A sua conta foi homologada pelo seu responsável. A carregar o painel...`),r({...e,status:`ativo`,approvedAt:t.app?.approvedAt||e.approvedAt||new Date().toLocaleString(`pt-AO`),approvedBy:t.app?.approvedBy||e.approvedBy||f})):t.status===`rejeitado`?y?.(`Aviso: A sua inscrição requer retificação documental junto do seu responsável.`):y?.(`A sua candidatura continua na fila de homologação do Administrador Central (${u}).`)},800)}},disabled:C,className:`w-full sm:flex-1 py-3.5 sm:py-4 px-6 bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-xs sm:text-sm rounded-full transition-all duration-200 shadow-[var(--shadow-soft-cta)] active:scale-[0.98] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-75`,children:C?v.jsxDEV(v.Fragment,{children:[v.jsxDEV(m,{className:`w-4 h-4 animate-spin text-white`},void 0,!1,{fileName:x,lineNumber:664,columnNumber:19},void 0),v.jsxDEV(`span`,{children:`A verificar...`},void 0,!1,{fileName:x,lineNumber:665,columnNumber:19},void 0)]},void 0,!0,{fileName:x,lineNumber:663,columnNumber:17},void 0):v.jsxDEV(v.Fragment,{children:[v.jsxDEV(n,{className:`w-4 h-4 text-white`},void 0,!1,{fileName:x,lineNumber:669,columnNumber:19},void 0),v.jsxDEV(`span`,{children:`Verificar Estado de Homologação`},void 0,!1,{fileName:x,lineNumber:670,columnNumber:19},void 0)]},void 0,!0,{fileName:x,lineNumber:668,columnNumber:17},void 0)},void 0,!1,{fileName:x,lineNumber:655,columnNumber:13},void 0)},void 0,!1,{fileName:x,lineNumber:654,columnNumber:11},void 0)},void 0,!1,{fileName:x,lineNumber:653,columnNumber:9},void 0),v.jsxDEV(`div`,{className:`mt-8 pt-6 border-t border-[#E8E8ED] w-full flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left stagger-5`,children:[v.jsxDEV(`button`,{id:`btn-discreet-support`,onClick:S,className:`inline-flex items-center gap-1.5 text-xs text-[#6E6E73] hover:text-[#232529] transition-colors cursor-pointer group`,children:[v.jsxDEV(`span`,{children:`Precisa de suporte?`},void 0,!1,{fileName:x,lineNumber:684,columnNumber:13},void 0),v.jsxDEV(`span`,{className:`font-semibold underline underline-offset-2 group-hover:text-[#E05A4F] transition-colors`,children:`Contactar o Apoio Institucional SIGRE`},void 0,!1,{fileName:x,lineNumber:685,columnNumber:13},void 0),v.jsxDEV(o,{className:`w-3 h-3 group-hover:translate-x-0.5 transition-transform`},void 0,!1,{fileName:x,lineNumber:688,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:679,columnNumber:11},void 0),v.jsxDEV(`button`,{id:`btn-pending-logout`,onClick:t,className:`inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E6E73] hover:text-[#232529] transition-colors cursor-pointer px-3.5 py-1.5 rounded-full hover:bg-white`,title:`Encerrar sessão`,children:[v.jsxDEV(s,{className:`w-3.5 h-3.5 text-[#6E6E73]`},void 0,!1,{fileName:x,lineNumber:697,columnNumber:13},void 0),v.jsxDEV(`span`,{children:`Encerrar sessão`},void 0,!1,{fileName:x,lineNumber:698,columnNumber:13},void 0)]},void 0,!0,{fileName:x,lineNumber:691,columnNumber:11},void 0)]},void 0,!0,{fileName:x,lineNumber:678,columnNumber:9},void 0)]},void 0,!0,{fileName:x,lineNumber:419,columnNumber:7},void 0)]},void 0,!0,{fileName:x,lineNumber:207,columnNumber:5},void 0)};export{S as PendingApprovalPage};