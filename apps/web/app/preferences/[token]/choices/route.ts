import { type Choice, saveChoices } from '@/lib/public-api';
import type { Channel } from '@/lib/types';

/** Chaque case s'appelle « événement canal ». */
const read = (box: FormDataEntryValue, accepted: boolean): Choice => {
  const [event, channel] = String(box).split(' ');
  return { event, channel: channel as Channel, accepted };
};

/** Un formulaire ordinaire : il marche aussi sans JavaScript, dans une messagerie par exemple. */
export async function POST(
  request: Request,
  { params }: RouteContext<'/preferences/[token]/choices'>,
) {
  const { token } = await params;
  const form = await request.formData();
  const stop = form.get('stop');
  const accepted = form.getAll('accepted');
  const saved = await saveChoices(
    token,
    stop ? [read(stop, false)] : form.getAll('shown').map((box) => read(box, accepted.includes(box))),
  );
  const page = `/preferences/${encodeURIComponent(token)}?saved=${saved ? 'yes' : 'no'}`;
  return new Response(null, { status: 303, headers: { Location: page } });
}
