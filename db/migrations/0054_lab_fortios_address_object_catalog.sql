-- 0054 · F2 FortiOS address_object · catálogo HW (SC-FTG-W).
-- Estende command_class do piloto e o trigger de plataformas.
-- NÃO semeia org/env (seed operacional no lab). Sem IP/credencial/segredo.
-- Sem I/O appliance; sem GRANT ao worker.

ALTER TABLE automation_playbook
  DROP CONSTRAINT IF EXISTS automation_playbook_command_class_check;

ALTER TABLE automation_playbook
  ADD CONSTRAINT automation_playbook_command_class_check
  CHECK (command_class = ANY (ARRAY[
    'vlan'::text,
    'firewall_policy'::text,
    'address_object'::text
  ]));

COMMENT ON CONSTRAINT automation_playbook_command_class_check ON automation_playbook IS
  'Piloto: vlan | firewall_policy | address_object (F2 Forti SC-FTG-W).';

ALTER TABLE automation_vendor_write_limit
  DROP CONSTRAINT IF EXISTS ck_automation_vendor_write_limit_piloto;

ALTER TABLE automation_vendor_write_limit
  ADD CONSTRAINT ck_automation_vendor_write_limit_piloto
  CHECK (
    (vendor = 'cisco_ios_xe' AND command_class = 'vlan')
    OR (vendor = 'fortios' AND command_class = 'firewall_policy')
    OR (vendor = 'fortios' AND command_class = 'address_object')
    OR (vendor = 'routeros' AND command_class = 'vlan')
  );

COMMENT ON CONSTRAINT ck_automation_vendor_write_limit_piloto ON automation_vendor_write_limit IS
  'Piloto vendor/classe: vlan (iosxe/routeros) · firewall_policy|address_object (fortios).';

CREATE OR REPLACE FUNCTION forbid_automation_playbook_invalid_pilot()
RETURNS trigger AS $$
BEGIN
  IF NOT (NEW.platforms <@ ARRAY['cisco_ios_xe', 'fortios', 'routeros']::text[]) THEN
    RAISE EXCEPTION 'playbook fora do piloto de plataformas cisco_ios_xe/fortios/routeros (D-5-B-06/D-7-01)';
  END IF;
  IF NEW.command_class = 'vlan'
     AND NOT ('cisco_ios_xe' = ANY (NEW.platforms) OR 'routeros' = ANY (NEW.platforms)) THEN
    RAISE EXCEPTION 'command_class vlan exige plataforma cisco_ios_xe ou routeros no piloto (D-5-B-06/D-7-01)';
  END IF;
  IF NEW.command_class = 'firewall_policy' AND NOT ('fortios' = ANY (NEW.platforms)) THEN
    RAISE EXCEPTION 'command_class firewall_policy exige plataforma fortios no piloto (D-5-B-06)';
  END IF;
  IF NEW.command_class = 'address_object' AND NOT ('fortios' = ANY (NEW.platforms)) THEN
    RAISE EXCEPTION 'command_class address_object exige plataforma fortios no piloto (SC-FTG-W)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Funções criadas após 0018 sob bootstrap ficam com netops_boot; sem isto,
-- CREATE OR REPLACE sob netops_owner (migrate.ts / reaplicar) falha com 42501.
ALTER FUNCTION forbid_automation_playbook_invalid_pilot() OWNER TO netops_owner;
