import {PDFDocument,StandardFonts,rgb,PDFName,PDFString} from 'pdf-lib';
import {Buffer} from 'node:buffer';
import {sections,safeSource} from '../../../public/comparison-content.js';

export async function renderPdf(report) {
  const doc=await PDFDocument.create();
  const regular=await doc.embedFont(StandardFonts.Helvetica);
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const supported=new Set(regular.getCharacterSet());
  const clean=s=>Array.from(String(s).normalize('NFC'),ch=>supported.has(ch.codePointAt(0))?ch:'?').join('');
  const teal=rgb(.01,.39,.36),ink=rgb(.07,.17,.26),gray=rgb(.24,.33,.41);
  doc.setTitle('MarcaFlow | Relatório comparativo de marcas');
  let page,y;
  function line(s,x,size,font,color){
    page.drawText(s,{x,y:y-size,size,font,color});
    y-=size*1.29;
  }
  function next(){
    page=doc.addPage([595,842]);y=808;
    line('MarcaFlow    /    Marcas     '+report.generatedAt.slice(0,10).split('-').reverse().join('/'),40,13,bold,teal);
    page.drawLine({start:{x:40,y:781},end:{x:555,y:781},color:teal,thickness:.8});
    page.drawText('Consulta pública do INPI     /     Análise preliminar                                      '+doc.getPageCount(),{x:40,y:23,font:regular,size:11,color:gray});
    y=765;
  }
  function wrap(text,font,size,width){
    const lines=[];let current='',used=0;
    const measure=s=>font.widthOfTextAtSize(s,size);
    for(const word of clean(text).split(/\s+/)){
      const part=(current?' ':'')+word;
      const w=measure(part);
      if(used+w<=width){current+=part;used+=w;continue;}
      if(current)lines.push(current);
      current='';used=0;
      for(const ch of word){
        const adv=measure(ch);
        if(used+adv>width){lines.push(current);current='';used=0;}
        current+=ch;used+=adv;
      }
    }
    if(current)lines.push(current);
    return lines;
  }
  next();
  const embedded=new Map();
  for(const block of sections(report)){
    if(doc.getPageCount()>=75)throw new RangeError('Relatório extenso.');
    if(block.heading){
      if(y<560)next();
      for(const l of wrap(block.title,bold,22,513))line(l,40,22,bold,ink);
      y-=12;continue;
    }
    let image;
    if(block.image){
      if(!embedded.has(block.image)){
        const bytes=Buffer.from(block.image,'base64');
        const jpg=await doc.embedJpg(Uint8Array.from(bytes));
        embedded.set(block.image,jpg);
      }
      image=embedded.get(block.image);
    }
    const titles=wrap(block.title,bold,16,510);
    const body=block.lines.flatMap(s=>wrap(s,regular,14.5,image?367:510));
    const link=safeSource(block.link);
    const height=titles.length*21+Math.max(image?138:0,body.length*19)+(link?21:0)+20;
    if(y-48<Math.min(height,710))next();
    for(const l of titles){if(y<74)next();line(l,40,16,bold,teal);}
    y-=5;
    if(image){
      const {width,height}=image.scaleToFit(127,132);
      page.drawImage(image,{x:553-width,y:y-height,width,height});
    }
    const first=page,top=y;
    for(const l of body){if(y<69)next();line(l,40,14.5,regular,ink);}
    if(image&&first===page)y=Math.min(y,top-138);
    if(link){
      if(y<67)next();
      const annotation=doc.context.obj({Type:'Annot',Subtype:'Link',Rect:[40,y-18,235,y+1],Border:[0,0,0],
        A:{Type:'Action',S:PDFName.of('URI'),URI:PDFString.of(link.replaceAll('(','%28').replaceAll(')','%29'))}});
      page.node.addAnnot(doc.context.register(annotation));
      line('Consultar fonte oficial',40,13,bold,rgb(.05,.32,.54));
    }
    y-=9;
    page.drawLine({start:{x:40,y},end:{x:555,y},color:rgb(.81,.86,.89),thickness:.6});
    y-=11;
  }
  return doc.save({objectsPerTick:Infinity});
}
