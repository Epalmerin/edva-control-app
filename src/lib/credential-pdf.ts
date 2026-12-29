import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from "pdf-lib";
import { CARD_HEIGHT, CARD_WIDTH, formatCredentialDate, type CredentialFields } from "./credential-data";
import { CREDENTIAL_LOGO, CREDENTIAL_REPSE_QR } from "./credential-assets";

export async function renderCredentialPDF(fields: CredentialFields, photoBytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Credencial EDVA"); doc.setAuthor("EDVA Publicidad"); doc.setCreator("EDVA Control App");
  const page = doc.addPage([612,792]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(CREDENTIAL_LOGO);
  const qr = await doc.embedPng(CREDENTIAL_REPSE_QR);
  const photo = await doc.embedJpg(photoBytes);
  if (photo.width > 1200 || photo.height > 1400 || photo.width < 50 || photo.height < 50) throw new Error("La fotografía debe ser una imagen válida de tamaño moderado.");
  const W=225, H=364, sx=CARD_WIDTH/W, sy=CARD_HEIGHT/H, ox=(612-2*CARD_WIDTH)/2, oy=(792-CARD_HEIGHT)/2;
  const white="#FFFFFF", ink="#202A32", grey="#5C6872", red="#CC3025", cream="#FFF7F6";
  const color=(hex:string)=>rgb(parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255);
  const rect=(x:number,y:number,w:number,h:number,fill:string,border?:string)=>page.drawRectangle({x:ox+x*sx,y:oy+y*sy,width:w*sx,height:h*sy,color:color(fill),...(border?{borderColor:color(border),borderWidth:0.35}:{})});
  const round=(x:number,y:number,w:number,h:number,fill:string,r=6)=>{
    rect(x+r,y,w-2*r,h,fill); rect(x,y+r,w,h-2*r,fill);
    for (const xx of [x+r,x+w-r]) for (const yy of [y+r,y+h-r]) page.drawEllipse({x:ox+xx*sx,y:oy+yy*sy,xScale:r*sx,yScale:r*sy,color:color(fill)});
  };
  const text=(x:number,y:number,w:number,value:string,size:number,font:PDFFont=regular,fill=ink,center=false)=>{
    // WinAnsi Latin glyphs; remove unsupported control characters, fail clearly for unsupported script.
    const v=value.replace(/[\u0000-\u001f\u007f]/g," ");
    const wanted=size*sx;
    const measured=font.widthOfTextAtSize(v,wanted);
    const fit=Math.min(wanted,(w*sx)/(measured||1)*wanted);
    if (fit<4.5) throw new Error("Un dato es demasiado largo para la credencial. Revisa el nombre, marca o tienda.");
    const at=ox+x*sx+(center?(w*sx-font.widthOfTextAtSize(v,fit))/2:0);
    page.drawText(v,{x:at,y:oy+y*sy,size:fit,font,color:color(fill)});
  };
  const img=(im:PDFImage,x:number,y:number,w:number,h:number)=>page.drawImage(im,{x:ox+x*sx,y:oy+y*sy,width:w*sx,height:h*sy});
  const label=(x:number,y:number,w:number,l:string,v:string)=>{text(x,y,w,l,7.6,bold,grey);text(x,y-14,w,v,10.5,bold);};
  const company=(x:number,y:number,fill=ink)=>{text(x,y,209,"EDVA PUBLICIDAD SA DE CV",9,bold,fill,true);text(x,y-12,209,"MARCA "+fields.brand,8.4,regular,fill,true);};
  rect(0,0,W,H,white,"#69717A"); rect(W,0,W,H,cream,"#69717A");
  round(0,H-8,W,8,red,3); img(logo,69,H-76,87,87*logo.height/logo.width);
  company(8,H-88);
  rect(62,143,101,116,white,"#D5DCE0");
  // The UI crops the original photo to the card portrait, without facial modification.
  img(photo,64,145,97,112);
  text(10,132,205,fields.role,10,bold,red,true);
  text(8,111,209,fields.firstLine,16,bold,ink,true);
  text(8,92,209,fields.secondLine,16,bold,ink,true);
  text(8,72,209,fields.storeName,10,bold,grey,true);
  round(12,15,201,36,red,6); text(12,30,201,"PERSONAL EXTERNO",12,bold,white,true);
  round(238,303,199,47,ink,7); company(233,332,white);
  round(238,253,199,43,white,6); label(247,284,90,"INGRESO",formatCredentialDate(fields.start)); label(344,284,85,"VIGENCIA",formatCredentialDate(fields.end));
  round(238,204,199,43,white,6); label(247,235,93,"RFC",fields.rfc); label(344,235,85,"IMSS / NSS",fields.nss);
  text(243,188,195,"No. DE ACUERDO",7.1,bold,grey);
  text(243,176,195,"STPS/UTD/DGIFT/ACR20260/2026",8.8,bold);
  text(243,161,195,"No. DE FOLIO DE INGRESO: 43104",8.3);
  round(282,48,110,110,white,4); img(qr,287,53,100,100);
  text(238,41,199,"CÓDIGO DE VERIFICACIÓN",7.5,bold,grey,true);
  text(238,22,199,"NAUCALPAN, ESTADO DE MÉXICO",7.9,regular,ink,true);
  text(238,10,199,"TEL. 55 53955413",8.4,bold,ink,true);
  return doc.save({useObjectStreams:false});
}
