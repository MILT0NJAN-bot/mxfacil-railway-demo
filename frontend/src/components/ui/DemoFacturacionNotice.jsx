import { API_ROOT } from '../../utils/config';

export default function DemoFacturacionNotice() {
  if (import.meta.env.VITE_FACTURACION_DEMO !== 'true') return null;
  return <aside role="note" style={{background:'#fff4d4',border:'1px solid #e8c66b',color:'#5d4200',padding:'12px 16px',borderRadius:10,marginBottom:18,lineHeight:1.5}}>
    <strong>Demostración local · datos ficticios</strong>
    <p style={{margin:'4px 0 0'}}>Las facturas y los pagos son simulados y no tienen validez fiscal. <a href={API_ROOT.replace(/\/api$/,'')+'/demo'} target="_blank" rel="noreferrer" style={{color:'#5d4200',textDecoration:'underline'}}>Ver cuentas y caso de prueba</a></p>
  </aside>;
}
