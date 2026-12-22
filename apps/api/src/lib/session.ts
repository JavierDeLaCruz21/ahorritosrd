import type { SessionResponse } from '@ahorritosrd/shared';
import type { Prisma } from '@prisma/client';
import { toProfileDTO, toUserDTO } from './mappers';

/** Respuesta estándar de sesión (usuario + perfil), creando el perfil si aún no existe. */
export async function buildSessionResponse(
  db: Prisma.TransactionClient,
  userId: string,
): Promise<SessionResponse> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { profile: true },
  });
  const profile = user.profile ?? (await db.profile.create({ data: { userId } }));
  return { user: toUserDTO(user), profile: toProfileDTO(profile) };
}
