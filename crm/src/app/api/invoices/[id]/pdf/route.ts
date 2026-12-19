import { generateTaxInvoicePDF } from '@/lib/pdf';
import { formatInvoiceRef } from '@/lib/financials';
import { getInvoices } from '@/app/actions';
import { NextRequest } from 'next/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const allInvoices = await getInvoices();
    const targetInvoice = allInvoices.find((inv: any) => String(inv.id) === String(id));

    if (!targetInvoice) {
      return new Response('Invoice Not Found', { status: 404 });
    }

    const pdfBuffer = await generateTaxInvoicePDF(targetInvoice);
    const invRef = formatInvoiceRef(targetInvoice.id);
    const safeProject = String(targetInvoice.project || '3DScanMetrics').replace(/[^a-zA-Z0-9_-]/g, '_');

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Invoice_${invRef}_${safeProject}.pdf"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    });
  } catch (err: any) {
    console.error('[Invoice PDF Error]', err);
    return new Response('Failed to generate Invoice PDF', { status: 500 });
  }
}
