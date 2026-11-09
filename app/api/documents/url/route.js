export async function POST() {
  return Response.json({ error: 'Website checks are disabled.' }, { status: 403 });
}
