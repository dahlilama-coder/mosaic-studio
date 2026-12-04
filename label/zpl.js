// Mosaic Label printer-language helpers: 1-bit bitmaps to ZPL graphics (^GFA / ~DG with ZPL compression),
// and RFID EPC encoding (GS1 SGTIN-96). No dependencies.
(function(){
'use strict';
const HEX='0123456789ABCDEF';
// ZPL ASCII compression of one row of hex digits.
function repeatCode(n){let s='';while(n>=400){s+='z';n-=400;}if(n>=20){s+=String.fromCharCode(102+Math.floor(n/20));n%=20;}if(n>0)s+=String.fromCharCode(70+n);return s;}
function compressRow(hex){
  let end=hex.length;
  let tail='';
  if(/0$/.test(hex)){const t=hex.replace(/0+$/,'');if(hex.length-t.length>1||t.length===0){end=t.length;tail=',';}}
  else if(/F$/.test(hex)){const t=hex.replace(/F+$/,'');if(hex.length-t.length>1||t.length===0){end=t.length;tail='!';}}
  let out='';for(let i=0;i<end;){const c=hex[i];let j=i+1;while(j<end&&hex[j]===c)j++;const n=j-i;out+=(n>1?repeatCode(n):'')+c;i=j;}
  return out+tail;}
// bits: Uint8Array of 0/1 (1 = black), w × h. Returns {bpr, total, data} with rows compressed and repeated rows as ':'.
function encodeBitmap(bits,w,h){const bpr=Math.ceil(w/8);let data='',prev=null;
  for(let y=0;y<h;y++){let hex='';
    for(let b=0;b<bpr;b++){let v=0;for(let k=0;k<8;k++){const x=b*8+k;v=(v<<1)|(x<w&&bits[y*w+x]?1:0);}hex+=HEX[v>>4]+HEX[v&15];}
    if(hex===prev)data+=':';else data+=compressRow(hex);prev=hex;}
  return {bpr,total:bpr*h,data};}
// Turns a w × h bitmap clockwise by 0/90/180/270 degrees. Returns {bits, w, h}.
function turnBits(bits,w,h,deg){if(!deg)return {bits,w,h};const out=new Uint8Array(w*h);
  if(deg===180){for(let i=0;i<w*h;i++)out[w*h-1-i]=bits[i];return {bits:out,w,h};}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=bits[y*w+x];if(!v)continue;
    if(deg===90)out[x*h+(h-1-y)]=1;else out[(w-1-x)*h+y]=1;}
  return {bits:out,w:h,h:w};}
const gfa=(bits,w,h)=>{const e=encodeBitmap(bits,w,h);return `^GFA,${e.total},${e.total},${e.bpr},${e.data}`;};
const downloadGraphic=(name,bits,w,h)=>{const e=encodeBitmap(bits,w,h);return `~DGR:${name}.GRF,${e.total},${e.bpr},${e.data}\n`;};

// RGBA pixels -> 1-bit. Threshold at mid-grey; inside `dither` rectangles (pictures) use Floyd–Steinberg error diffusion.
function toBits(rgba,w,h,dither=[]){const lum=new Float32Array(w*h);
  for(let i=0,p=0;i<w*h;i++,p+=4){const a=rgba[p+3]/255;lum[i]=255-a*(255-(0.299*rgba[p]+0.587*rgba[p+1]+0.114*rgba[p+2]));}
  const bits=new Uint8Array(w*h);for(let i=0;i<w*h;i++)bits[i]=lum[i]<128?1:0;
  for(const r of dither){const x0=Math.max(0,r.x|0),y0=Math.max(0,r.y|0),x1=Math.min(w,Math.ceil(r.x+r.w)),y1=Math.min(h,Math.ceil(r.y+r.h));
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=y*w+x,o=lum[i],n=o<128?0:255,e=o-n;bits[i]=n===0?1:0;
      if(x+1<x1)lum[i+1]+=e*7/16;if(y+1<y1){if(x>x0)lum[i+w-1]+=e*3/16;lum[i+w]+=e*5/16;if(x+1<x1)lum[i+w+1]+=e/16;}}}
  return bits;}

// ---- RFID
const toHexASCII=s=>[...new TextEncoder().encode(s)].map(b=>HEX[b>>4]+HEX[b&15]).join('');
// GS1 SGTIN-96 EPC (24 hex digits) from a GTIN, a serial number, the company prefix length (6–12) and a filter value (0–7).
const SG_PART=[[12,40,4],[11,37,7],[10,34,10],[9,30,14],[8,27,17],[7,24,20],[6,20,24]];
function sgtin96(gtin,serial,cpLen=7,filter=1){
  gtin=String(gtin).replace(/\D/g,'');if(gtin.length<14)gtin=gtin.padStart(14,'0');if(gtin.length!==14)throw new Error('SGTIN needs a GTIN of up to 14 digits');
  cpLen=+cpLen;const part=SG_PART.findIndex(p=>p[0]===cpLen);if(part<0)throw new Error('Company prefix length must be 6 to 12');
  const [,cpBits,irBits]=SG_PART[part];const cp=BigInt(gtin.slice(1,1+cpLen)),ir=BigInt(gtin[0]+gtin.slice(1+cpLen,13));
  const ser=BigInt(String(serial).replace(/\D/g,'')||'0');if(ser>=(1n<<38n))throw new Error('SGTIN-96 serial must be below 274877906944');
  let v=0x30n;v=(v<<3n)|BigInt(+filter&7);v=(v<<3n)|BigInt(part);v=(v<<BigInt(cpBits))|cp;v=(v<<BigInt(irBits))|ir;v=(v<<38n)|ser;
  return v.toString(16).toUpperCase().padStart(24,'0');}
// ZPL for writing a tag's EPC memory (Gen 2), hex data. Returns '' when there is nothing to write.
function rfidWrite(hex){hex=String(hex||'').replace(/\s/g,'').toUpperCase();if(!hex)return '';
  if(!/^[0-9A-F]+$/.test(hex))throw new Error('RFID data must be hexadecimal (0-9, A-F)');if(hex.length%4)throw new Error('RFID data must be whole 16-bit words (a multiple of 4 hex digits)');
  return `^RS8^RFW,H,,,A^FD${hex}^FS`;}
window.MosaicZPL={turnBits,encodeBitmap,compressRow,gfa,downloadGraphic,toBits,sgtin96,rfidWrite,toHexASCII};
})();
