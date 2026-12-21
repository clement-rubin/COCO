-- Purge quotidienne : les notifications lues depuis plus de 30 jours sont supprimées.
-- Demande l'extension pg_cron (incluse dans Supabase). Idempotent : relancer
-- ce script remplace la tâche existante du même nom.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'coco-clean-notifications',
  '15 3 * * *',
  $$delete from public.notifications where read = true and created_at < now() - interval '30 days'$$
);
