import { NextRequest } from 'next/server';
import { handleApi } from '@/lib/router';

// Catch-all API entry point: every /api/* request goes through the central router
// (auth, RBAC, tenant scoping and audit logging are enforced there).

export async function GET(req: NextRequest) {
  return handleApi('GET', new URL(req.url).pathname, req);
}
export async function POST(req: NextRequest) {
  return handleApi('POST', new URL(req.url).pathname, req);
}
export async function PATCH(req: NextRequest) {
  return handleApi('PATCH', new URL(req.url).pathname, req);
}
export async function PUT(req: NextRequest) {
  return handleApi('PUT', new URL(req.url).pathname, req);
}
export async function DELETE(req: NextRequest) {
  return handleApi('DELETE', new URL(req.url).pathname, req);
}
