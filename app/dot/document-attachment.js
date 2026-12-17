import EditorIcon from './editor-icon';
import './file-picker.css';

const units=['Б','КБ','МБ','ГБ'];
const decimal=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});

export default function DocumentAttachment({assetId,filename,byteSize}) {
  const known=Number.isFinite(byteSize)&&byteSize>0;
  const unit=known?Math.min(units.length-1,Math.floor(Math.log10(byteSize)/3)):0;
  return <a className="document-attachment" href={'/api/workspace/v1/media/'+assetId} download={filename||true}>
    <EditorIcon name="file"/>
    <span>
      <strong>{filename||'Скачать файл'}</strong>
      {known&&<small>{decimal.format(byteSize/1000**unit)} {units[unit]}</small>}
    </span>
  </a>;
}
