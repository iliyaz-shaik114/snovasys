import { z } from 'zod';

export const documentIdParamSchema = z.object({
  id: z.string().uuid('Invalid document identifier'),
});

export const shareDocumentSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid collaborator email is required').max(255),
  permissionLevel: z.enum(['VIEW', 'DOWNLOAD']),
});

export const revokeShareParamSchema = z.object({
  id: z.string().uuid('Invalid document identifier'),
  userId: z.string().uuid('Invalid user identifier'),
});

export const userSearchQuerySchema = z.object({
  email: z.string().trim().toLowerCase().min(2).max(255),
});
