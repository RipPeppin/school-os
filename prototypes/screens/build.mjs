import fs from "node:fs";
// Puts the icons named below into screens.html. Run it after you add a name: node build.mjs
const page=new URL("screens.html",import.meta.url);
const D=fs.realpathSync(new URL("../../packages/ui/node_modules/lucide-react",import.meta.url))+"/dist/esm/icons/";
const M={next:"chevron-right",check:"check",clock:"clock",edit:"pencil",send:"send",play:"circle-play",goal:"target",alert:"circle-alert",test:"clipboard-check",quiz:"list-checks",homework:"backpack",science:"flask-conical",english:"book-open",arabic:"languages",islamic:"moon-star",math:"calculator",message:"message-square",units:"library",file:"file-text",present:"user-check",upload:"upload",home:"house",classes:"users-round",hub:"briefcase",talk:"messages-square",student:"graduation-cap",calendar:"calendar-days",phone:"phone",sliders:"sliders-horizontal",up:"arrow-up",down:"arrow-down",lock:"lock",dots:"ellipsis",smile:"smile-plus",reply:"reply",copy:"copy",bookmark:"bookmark",trash:"trash-2",undo:"undo-2",pin:"pin",mute:"bell-off",unread:"mail",group:"users",sun:"sun",bus:"bus",person:"user",prev:"chevron-left",plus:"plus",mobile:"smartphone",close:"x",lunch:"utensils",print:"printer",download:"download",project:"kanban",memo:"newspaper",ball:"volleyball"},I={};
const read=n=>{const s=fs.readFileSync(D+n+".mjs","utf8"),r=s.match(/from '\.\/([\w-]+)\.mjs'/);if(!s.includes("__iconData = ")&&r)return read(r[1]);return Function("return "+s.match(/__iconData = (\{[\s\S]*?\n\});/)[1])().node};
for(const [k,n] of Object.entries(M))I[k]=read(n).map(([t,a])=>`<${t} ${Object.entries(a).filter(x=>x[0]!="key").map(([p,v])=>`${p}="${v}"`).join(" ")}/>`).join("");
const html=fs.readFileSync(page,"utf8");
fs.writeFileSync(page,html.replace(/^const I=.*;$/m,()=>`const I=${JSON.stringify(I)};`));
console.log(Object.keys(I).length,"icons");
