// Mosaic Label spreadsheet reader: Excel .xlsx workbooks (and .xlsm), no dependencies.
// readXLSX(bytes) -> {sheets:[{name, rows:[[cell text…]…]}]}. Dates come out as YYYY-MM-DD (with HH:mm when they have a time).
(function(){
'use strict';
async function inflateRaw(u8){const ds=new DecompressionStream('deflate-raw');const w=ds.writable.getWriter();w.write(u8);w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());}
// Reads the zip's central directory and returns name -> async () => bytes.
function unzip(buf){const u8=buf instanceof Uint8Array?buf:new Uint8Array(buf),dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  let eocd=-1;for(let i=u8.length-22;i>=Math.max(0,u8.length-65557);i--)if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;}
  if(eocd<0)throw new Error('This is not an Excel .xlsx file');
  const n=dv.getUint16(eocd+10,true);let p=dv.getUint32(eocd+16,true);const files={};const td=new TextDecoder();
  for(let k=0;k<n;k++){if(dv.getUint32(p,true)!==0x02014b50)throw new Error('The workbook is damaged');
    const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
    const name=td.decode(u8.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
    files[name]=async()=>{const ln=dv.getUint16(off+26,true),le=dv.getUint16(off+28,true),start=off+30+ln+le,data=u8.subarray(start,start+csize);
      if(method===0)return data;if(method===8)return inflateRaw(data);throw new Error('Unsupported compression in the workbook');};}
  return files;}
const parseXML=t=>new DOMParser().parseFromString(t,'application/xml');
const kids=(el,name)=>[...el.getElementsByTagName('*')].filter(e=>e.localName===name);
const kid=(el,name)=>{for(const c of el.children)if(c.localName===name)return c;return null;};
const colIndex=ref=>{let n=0;for(const ch of ref.replace(/\d+$/,''))n=n*26+(ch.charCodeAt(0)-64);return n-1;};
const BUILTIN_DATE=new Set([14,15,16,17,18,19,20,21,22,27,30,36,45,46,47,50,57]);
const isDateFormat=f=>{const s=f.replace(/"[^"]*"|\[[^\]]*\]|\\./g,'');return /[dmyhs]/i.test(s)&&!/^[#0.,%\s]*$/.test(s)&&!/^general$/i.test(s);};
const pad=n=>String(n).padStart(2,'0');
function excelDate(v,date1904){const n=+v;if(isNaN(n))return v;const ms=Math.round((n+(date1904?1462:0))*864e5)+Date.UTC(1899,11,30);const d=new Date(ms);
  const day=`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`,frac=n%1;
  if(n<1)return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;return frac>1e-9?`${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`:day;}
const cleanNum=v=>{const n=Number(v);if(!isFinite(n)||v.trim()==='')return v;return String(+n.toPrecision(15));};
const text=el=>{if(!el)return '';const ts=kids(el,'t');return ts.length?ts.filter(t=>t.parentNode.localName!=='rPh').map(t=>t.textContent).join(''):el.textContent;};

async function readXLSX(buf){const files=unzip(buf);const get=async n=>{const f=files[n];return f?new TextDecoder().decode(await f()):null;};
  const wbx=await get('xl/workbook.xml');if(!wbx)throw new Error('This is not an Excel .xlsx file');const wb=parseXML(wbx);
  const date1904=kids(wb,'workbookPr').some(e=>/^(1|true)$/.test(e.getAttribute('date1904')||''));
  const rels={};const rx=await get('xl/_rels/workbook.xml.rels');if(rx)for(const r of kids(parseXML(rx),'Relationship'))rels[r.getAttribute('Id')]=r.getAttribute('Target');
  const shared=[];const ssx=await get('xl/sharedStrings.xml');if(ssx)for(const si of kids(parseXML(ssx),'si'))shared.push(text(si));
  const dateStyle=[];const stx=await get('xl/styles.xml');
  if(stx){const st=parseXML(stx);const custom={};for(const f of kids(st,'numFmt'))custom[+f.getAttribute('numFmtId')]=f.getAttribute('formatCode')||'';
    const xfs=kids(st,'cellXfs')[0];if(xfs)for(const x of xfs.children){if(x.localName!=='xf')continue;const id=+(x.getAttribute('numFmtId')||0);dateStyle.push(BUILTIN_DATE.has(id)||(custom[id]!=null&&isDateFormat(custom[id])));}}
  const sheets=[];
  for(const s of kids(wb,'sheet')){const rid=s.getAttribute('r:id')||[...s.attributes].find(a=>a.localName==='id')?.value;let target=rels[rid]||'';
    if(!target)continue;target=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
    const sx=await get(target);if(!sx)continue;const doc=parseXML(sx);const rows=[];
    for(const row of kids(doc,'row')){const ri=+(row.getAttribute('r')||rows.length+1)-1;const out=[];
      let ci=0;for(const c of row.children){if(c.localName!=='c')continue;const ref=c.getAttribute('r');if(ref)ci=colIndex(ref);
        const t=c.getAttribute('t')||'n',v=kid(c,'v'),sIdx=+(c.getAttribute('s')||0);let val='';
        if(t==='s')val=v?shared[+v.textContent]??'':'';else if(t==='inlineStr')val=text(kid(c,'is'));else if(t==='str')val=v?v.textContent:'';
        else if(t==='b')val=v&&v.textContent==='1'?'TRUE':'FALSE';else if(t==='e')val=v?v.textContent:'';
        else if(t==='d')val=v?v.textContent.replace('T',' ').replace(/:00(\.000)?Z?$/,''):'';
        else if(v){val=dateStyle[sIdx]?excelDate(v.textContent,date1904):cleanNum(v.textContent);}
        out[ci]=val;ci++;}
      rows[ri]=Array.from(out,x=>x??'');}
    const dense=Array.from(rows,r=>r||[]);while(dense.length&&!dense[dense.length-1].some(x=>x!==''))dense.pop();
    sheets.push({name:s.getAttribute('name')||`Sheet ${sheets.length+1}`,rows:dense});}
  return {sheets};}
// Rows -> {columns, rows}: the first non-empty row is the header; rows are padded to the column count.
function rowsToData(rows){const start=rows.findIndex(r=>r.some(c=>String(c).trim()!==''));if(start<0)return {columns:[],rows:[]};
  const head=rows[start],w=Math.max(...rows.slice(start).map(r=>r.length));
  const columns=Array.from({length:w},(_,i)=>String(head[i]??'').trim()||`Column ${i+1}`);
  const body=rows.slice(start+1).filter(r=>r.some(c=>String(c).trim()!=='')).map(r=>Array.from({length:w},(_,i)=>String(r[i]??'')));
  return {columns,rows:body};}
window.MosaicXLSX={readXLSX,rowsToData};
})();
