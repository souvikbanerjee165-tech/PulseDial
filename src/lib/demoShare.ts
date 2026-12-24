import { formatPhoneDisplay } from './phone';

export function buildDemoEmailHref(params: {
  demoNumber: string;
  demoName: string;
  recipientEmail?: string;
  recipientName?: string;
}): string {
  const pretty = formatPhoneDisplay(params.demoNumber);
  const greeting = params.recipientName ? `Hi ${params.recipientName},` : 'Hi Doctor,';
  const subject = `Try our ${params.demoName} live (${pretty})`;
  const body = [
    greeting,
    '',
    `As promised on our call, here is our live ${params.demoName} demo number:`,
    '',
    `Tap to call: ${params.demoNumber} (${pretty})`,
    '',
    'Feel free to test it anytime like a real patient calling your practice.',
    '',
    'Best,',
    'EnamelSoft Team',
  ].join('\n');

  const to = encodeURIComponent(params.recipientEmail || '');
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function shareDemoNumber(params: {
  demoNumber: string;
  demoName: string;
  recipientName?: string;
}): Promise<'shared' | 'copied'> {
  const pretty = formatPhoneDisplay(params.demoNumber);
  const text = `${params.demoName} — Live Demo Number: ${pretty} (${params.demoNumber})`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: params.demoName,
        text,
      });
      return 'shared';
    } catch {
      // User dismissed or browser blocked; fall through to copy
    }
  }

  await navigator.clipboard?.writeText(text).catch(() => {});
  return 'copied';
}

export function downloadDemoVCard(demoNumber: string, demoName: string): void {
  const vcard = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${demoName}`,
    `ORG:EnamelSoft`,
    `TEL;TYPE=CELL,VOICE:${demoNumber}`,
    `NOTE:Live AI Dental Receptionist Demo Line`,
    'END:VCARD',
  ].join('\r\n');

  const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'EnamelSoft-AI-Demo.vcf';
  a.click();
  URL.revokeObjectURL(url);
}
