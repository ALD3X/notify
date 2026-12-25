import { NotFoundException } from '@nestjs/common';

export const notFound = (id: string) =>
  new NotFoundException(`L'app « ${id} » n'existe pas.`);
