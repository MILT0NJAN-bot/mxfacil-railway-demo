"""PDFs ficticios de la demostracion local. Nunca firma ni timbra CFDI."""
import argparse
import io
import json
import sys
from decimal import Decimal
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

NAVY = colors.HexColor('#16324f')
TEAL = colors.HexColor('#167d8d')
PALE = colors.HexColor('#eef6f8')
GRAY = colors.HexColor('#526273')
WIDTH = A4[0] - 36 * mm
STYLES = getSampleStyleSheet()
STYLES.add(ParagraphStyle(name='TitleDemo', fontName='Helvetica-Bold', fontSize=22, leading=26, textColor=NAVY, spaceAfter=10))
STYLES.add(ParagraphStyle(name='SectionDemo', fontName='Helvetica-Bold', fontSize=12, leading=16, textColor=TEAL, spaceBefore=12, spaceAfter=7))
STYLES.add(ParagraphStyle(name='BodyDemo', fontName='Helvetica', fontSize=9, leading=13, spaceAfter=7, textColor=NAVY))
STYLES.add(ParagraphStyle(name='SmallDemo', fontName='Helvetica', fontSize=8, leading=11, textColor=GRAY, spaceAfter=5))
STYLES.add(ParagraphStyle(name='RightDemo', parent=STYLES['BodyDemo'], alignment=TA_RIGHT))


def p(text, style='BodyDemo'):
    return Paragraph(escape(str(text)).replace('\n', '<br/>'), STYLES[style])


def money(value):
    return '${:,.2f}'.format(Decimal(str(value or 0)))


def table(rows, widths):
    cells = [[p(cell, 'SmallDemo') for cell in row] for row in rows]
    result = Table(cells, colWidths=widths, repeatRows=1, hAlign='LEFT')
    result.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), PALE),
        ('LINEBELOW', (0, 0), (-1, 0), .8, TEAL),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 7),
        ('RIGHTPADDING', (0, 0), (-1, -1), 7),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('LINEBELOW', (0, 1), (-1, -1), .3, colors.HexColor('#dde5eb')),
    ]))
    return result


def footer(canvas, document):
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor('#d5e1e8'))
    canvas.line(18 * mm, 17 * mm, A4[0] - 18 * mm, 17 * mm)
    canvas.setFont('Helvetica', 7)
    canvas.setFillColor(GRAY)
    canvas.drawString(18 * mm, 12 * mm, 'DEMO LOCAL - DATOS FICTICIOS - SIN VALIDEZ FISCAL')
    canvas.drawRightString(A4[0] - 18 * mm, 12 * mm, str(document.page))
    canvas.restoreState()


def build(story):
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm,
                                 topMargin=18 * mm, bottomMargin=23 * mm,
                                 title='Demostracion de facturacion - sin validez fiscal', author='Comercio Facil Demo')
    document.build(story, onFirstPage=footer, onLaterPages=footer)
    return output.getvalue()


def invoice(data):
    kinds = {'I': 'Factura simulada', 'E': 'Nota de credito simulada', 'P': 'Complemento de pago simulado'}
    issuer, customer = data['issuer'], data['customer']
    story = [p('COMPROBANTE SIMULADO', 'TitleDemo'),
             p('Demostracion local. Este archivo no proviene del SAT ni de Facturapi y no acredita una operacion real.'),
             p(kinds[data['type']], 'SectionDemo'),
             p(f"Serie y folio: {data['series']} {data['folio']}    Fecha: {data['date']}", 'SmallDemo'),
             p(f"Identificador de demostracion (UUID simulado): {data['uuid']}", 'SmallDemo')]
    story.append(table([
        ['Emisor ficticio', 'Receptor ficticio'],
        [f"{issuer['nombre']}\nRFC {issuer['rfc']}\nRegimen {issuer['regimen']} - CP {issuer['cp']}",
         f"{customer['legal_name']}\nRFC {customer['tax_id']}\nRegimen {customer['tax_system']} - CP {customer['address']['zip']}"],
    ], [WIDTH / 2, WIDTH / 2]))
    story.append(Spacer(1, 8 * mm))
    if data['type'] == 'P':
        payment = data['payment']
        story += [p('Pago ficticio documentado', 'SectionDemo'),
                  table([['Dato', 'Valor'],
                         ['Importe recibido', money(payment['amount'])],
                         ['Parcialidad', payment['installment']],
                         ['Saldo anterior', money(payment['last_balance'])],
                         ['Saldo restante', money(Decimal(str(payment['last_balance'])) - Decimal(str(payment['amount'])))],
                         ['Factura relacionada', payment['uuid']]], [54 * mm, WIDTH - 54 * mm]),
                  p('Total del comprobante: $0.00', 'RightDemo'),
                  p('El importe recibido se encuentra en el complemento. No se movio dinero real.', 'SmallDemo')]
    else:
        rows = [['Concepto ficticio', 'Cantidad', 'Importe neto']]
        rows += [[item['product']['description'], str(item['quantity']), money(item['amount'])] for item in data['items']]
        story += [table(rows, [WIDTH - 62 * mm, 20 * mm, 42 * mm]), Spacer(1, 6 * mm),
                  p(f"Subtotal: {money(data['subtotal'])}", 'RightDemo'),
                  p(f"Impuestos de demostracion: {money(Decimal(str(data['total'])) - Decimal(str(data['subtotal'])))}", 'RightDemo'),
                  p(f"Total MXN: {money(data['total'])}", 'RightDemo'),
                  p(f"Metodo: {data.get('method', '')}    Forma: {data.get('form', '')}", 'SmallDemo')]
    story += [Spacer(1, 7 * mm), p('Uso exclusivo para probar pantallas, calculos, permisos y descargas. Las tasas y claves de este ejemplo no constituyen una clasificacion fiscal de productos reales.', 'SmallDemo')]
    return build(story)


def guide(case):
    story = [p('Caso de prueba\nFacturacion electronica', 'TitleDemo'),
             p(case['date'], 'SectionDemo'),
             p('Empresa persona moral, dos proveedores personas fisicas y un comprador ficticios. La demostracion es local, con proveedor fiscal simulado. No utiliza CSD, no timbra en Facturapi y no cobra dinero.'),
             p('1. Abrir la demostracion', 'SectionDemo'),
             p('Abre Docker Desktop. En la carpeta del proyecto haz doble clic en Abrir-demo-facturacion.cmd. Deja esa consola abierta durante la prueba.'),
             p('Alternativa desde la raiz: npm --prefix backend run facturacion:demo', 'SmallDemo'),
             p('Interfaz: http://127.0.0.1:5179\nGuia interactiva: http://127.0.0.1:3009/demo'),
             p('2. Cuentas preparadas', 'SectionDemo')]
    rows = [['Rol', 'Correo de acceso']]
    rows += [[{'admin': 'Administrador', 'vendedor': 'Proveedor', 'cliente': 'Comprador'}[u['role']], u['email']] for u in case['users']]
    story += [table(rows, [45 * mm, WIDTH - 45 * mm]),
              p('Contrasena para todas las cuentas: ' + case['password']),
              p('Usa sesiones de navegador separadas o cierra sesion al cambiar de rol. Cada nuevo arranque crea otra base de demostracion; los folios iniciales vuelven a ser 1, 2 y 3.', 'SmallDemo'),
              p('3. Pedidos disponibles', 'SectionDemo'),
              table([['Pedido', 'Contenido', 'Total MXN'],
                     ['1 - Pagado', '2 rastrillos de Raul + 1 bolsa de frijoles de Gabriel', '$440.64'],
                     ['2 - Credito', '1 rastrillo de Raul; PPD con dos pagos ficticios', '$118.32'],
                     ['3 - Devolucion', '1 rastrillo pagado; permite devolver el total', '$118.32']], [31 * mm, WIDTH - 60 * mm, 29 * mm]),
              PageBreak()]
    story += [p('Compra y comisiones', 'TitleDemo'),
              p('A. Facturas de la compra multivendedor', 'SectionDemo'),
              p('Entra como cliente@example.test y abre Mis facturas con el pedido 1. Pulsa Consultar proveedores de mi compra. Elige a Raul, metodo PUE y forma 03 - Transferencia. Prepara y revisa antes de Solicitar emision de prueba. Repite el proceso con Gabriel.'),
              table([['Emisor', 'Subtotal', 'IVA', 'Total'],
                     ['Raul - 2 rastrillos', '$204.00', '$32.64', '$236.64'],
                     ['Gabriel - 1 bolsa', '$204.00', '$0.00', '$204.00'],
                     ['Compra completa', '$408.00', '$32.64', '$440.64']], [WIDTH - 78 * mm, 26 * mm, 26 * mm, 26 * mm]),
              p('Resultado: dos UUID simulados, dos facturas identificadas como Prueba y XML/PDF descargables. Al repetir la emision de una factura confirmada conserva el mismo UUID.'),
              p('B. Comision al proveedor', 'SectionDemo'),
              p('Entra como admin@example.test y abre Facturacion con el pedido 1. Elige Comercio Facil Demo como emisor, PUE y forma 03. Proveedor receptor: 1. Evidencia: DEMO-LIQ-001. Clave SAT: 80141601. Unidad: E48. Tratamiento: IVA16.'),
              p('Prepara y emite. Repite con proveedor receptor 2 y evidencia DEMO-LIQ-002.'),
              table([['Comision', 'Base', 'IVA', 'Total'],
                     ['Al proveedor 1', '$4.00', '$0.64', '$4.64'],
                     ['Al proveedor 2', '$4.00', '$0.64', '$4.64']], [WIDTH - 78 * mm, 26 * mm, 26 * mm, 26 * mm]),
              p('El receptor de cada comision debe ser el proveedor correspondiente. El comprador recibe las facturas de mercancia, no estas comisiones.'),
              p('Comprobacion de permisos', 'SectionDemo'),
              p('Con otra@example.test no deben aparecer estos comprobantes. Gabriel no debe gestionar facturas de Raul. Un RFC con formato invalido debe rechazarse.'),
              PageBreak()]
    story += [p('Credito, devolucion y cierre', 'TitleDemo'),
              p('C. Dos complementos de pago', 'SectionDemo'),
              p('Entra como vendedor@example.test. Abre Facturacion del pedido 2, elige a Raul, metodo PPD y forma 99. Prepara y emite la factura de $118.32.'),
              p('Abre Operaciones del emisor y elige Registrar cobro y preparar complemento. Importe: 59.16. Referencia: DEMO-PARCIAL-1. Fecha: la fecha y hora actual con zona, nunca futura. Forma: 03. Prepara y emite el complemento. Repite con referencia DEMO-PARCIAL-2.'),
              table([['Movimiento', 'Recibido', 'Saldo restante', 'Total CFDI P'],
                     ['Parcialidad 1', '$59.16', '$59.16', '$0.00'],
                     ['Parcialidad 2', '$59.16', '$0.00', '$0.00']], [WIDTH - 89 * mm, 28 * mm, 31 * mm, 30 * mm]),
              p('D. Devolucion total y cancelacion', 'SectionDemo'),
              p('Con Raul, prepara y emite primero la factura PUE del pedido 3, por $118.32. Cambia a admin@example.test: en Pedidos abre #3 y registra el reembolso total con referencia DEMO-REEMB-003. Es un registro ficticio de esta base de demostracion.'),
              p('Vuelve a Raul y al comprobante del pedido 3. En Operaciones del emisor elige Devolucion total, forma 03 y evidencia DEMO-DEV-003. Prepara y emite: el egreso debe ser $118.32 y relacionarse con la factura original.'),
              p('Opcional: sobre ese egreso solicita cancelacion por motivo 02 con evidencia DEMO-CANCEL-003. Debe quedar Cancelada y ofrecer un acuse simulado correspondiente al UUID.'),
              p('Lista de resultados', 'SectionDemo'),
              table([['Revision', 'Resultado / incidencia'],
                     ['Dos facturas de mercancia + dos comisiones', ''],
                     ['PPD + dos REP; saldo cero', ''],
                     ['Egreso total y cancelacion simulada', ''],
                     ['XML/PDF abren y muestran datos ficticios', ''],
                     ['Separacion de usuarios y ausencia de duplicados', '']], [WIDTH - 58 * mm, 58 * mm]),
              p('Pendientes fuera de este ensayo: retenciones de plataforma, factura global y devoluciones parciales. Los impuestos de este caso son ilustrativos; no se calcula ni se paga retencion fiscal.', 'SmallDemo')]
    return build(story)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--guide', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    content = guide(json.loads(args.guide.read_text(encoding='utf-8'))) if args.guide else invoice(json.load(sys.stdin.buffer))
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(content)
    else:
        sys.stdout.buffer.write(content)
