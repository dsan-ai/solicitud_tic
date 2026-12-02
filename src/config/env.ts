import { z } from 'zod';

const envSchema = z
  .object({
    VITE_DATA_ADAPTER: z.enum(['local', 'supabase']).default('local'),
    VITE_BASE_PATH: z.string().default('./'),
    VITE_SUPABASE_URL: z.string().optional().default(''),
    VITE_SUPABASE_ANON_KEY: z.string().optional().default(''),
  })
  .superRefine((val, ctx) => {
    if (val.VITE_DATA_ADAPTER === 'supabase') {
      if (!val.VITE_SUPABASE_URL || !val.VITE_SUPABASE_URL.startsWith('https://')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['VITE_SUPABASE_URL'],
          message: 'VITE_SUPABASE_URL debe ser una URL HTTPS válida cuando VITE_DATA_ADAPTER=supabase.',
        });
      }
      if (!val.VITE_SUPABASE_ANON_KEY || val.VITE_SUPABASE_ANON_KEY.length < 20) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['VITE_SUPABASE_ANON_KEY'],
          message: 'VITE_SUPABASE_ANON_KEY es obligatorio en modo supabase.',
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(raw: Record<string, string | boolean | undefined> = import.meta.env): AppEnv {
  const parsed = envSchema.safeParse({
    VITE_DATA_ADAPTER: raw.VITE_DATA_ADAPTER,
    VITE_BASE_PATH: raw.VITE_BASE_PATH,
    VITE_SUPABASE_URL: raw.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: raw.VITE_SUPABASE_ANON_KEY,
  });

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración de entorno inválida: ${details}`);
  }
  return parsed.data;
}
