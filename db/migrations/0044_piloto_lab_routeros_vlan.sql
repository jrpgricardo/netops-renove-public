-- 0044 · Incremento 0045 / Piloto lab RouterOS VLAN · W1-RosVlan (ADR-0037, ADR-0038).
--
-- Herda 0035-0043 sem os reabrir. Este corte estende o piloto fechado
-- (D-5-B-06) e o piloto de laboratório (D-6-01) para incluir RouterOS/VLAN
-- em bancada lab (RB5009), conforme ADR-0037 (D-7-01…04) e ADR-0038
-- (D-7-05…10). Produção continua fora — `lab_only=true` (0043) permanece
-- inalterado e nenhuma linha aqui relaxa esse invariante.
--
-- Proibições que valem para todo este arquivo: nenhum playbook AWX real,
-- nenhum IP/hostname/credencial de bancada, nenhum GRANT ao worker
-- (ADR-0030), nenhuma alteração em nftables/allowlist de host (D-7-11 fora
-- de escopo deste ADR).

-- ============================================================
-- 1. automation_vendor_write_limit · piloto estendido (D-7-01, ADR-0038 §1)
-- ============================================================

ALTER TABLE automation_vendor_write_limit
  DROP CONSTRAINT IF EXISTS ck_automation_vendor_write_limit_piloto;

ALTER TABLE automation_vendor_write_limit
  ADD CONSTRAINT ck_automation_vendor_write_limit_piloto
  CHECK ((vendor, command_class) IN (
    ('cisco_ios_xe', 'vlan'),
    ('fortios', 'firewall_policy'),
    -- Incremento 0045 (ADR-0038 D-7-01): bridge VLAN filtering em RouterOS,
    -- restrito ao lab (automation_inventory_binding.lab_class), nunca produção.
    ('routeros', 'vlan')
  ));

COMMENT ON CONSTRAINT ck_automation_vendor_write_limit_piloto ON automation_vendor_write_limit IS
  'Piloto fechado (D-5-B-06 + D-7-01/ADR-0038): qualquer combinação vendor/classe fora desta lista é rejeitada na origem.';

-- ============================================================
-- 2. automation_inventory_binding · lab_class estendido (D-7-02, ADR-0037)
-- ============================================================

ALTER TABLE automation_inventory_binding
  DROP CONSTRAINT IF EXISTS automation_inventory_binding_lab_class_check;

ALTER TABLE automation_inventory_binding
  ADD CONSTRAINT ck_automation_inventory_binding_lab_class
  CHECK (lab_class IN (
    'simulador_iosxe_vlan',
    'simulador_fortios_policy',
    -- Incremento 0045 (ADR-0037 D-7-02): bancada lab RouterOS (RB5009) como
    -- alvo executável. Evidência principal do piloto = hardware, não
    -- simulador (D-7-03 B); simulador RouterOS VLAN write é opcional.
    'lab_routeros_vlan'
  ));

COMMENT ON CONSTRAINT ck_automation_inventory_binding_lab_class ON automation_inventory_binding IS
  'Piloto de laboratório (D-6-01 A + D-7-02/ADR-0037): ausência de binding ativo nestas classes é alvo_nao_laboratorio (FR-117), mesmo com allowlist válida.';

-- ============================================================
-- 3. automation_playbook · guarda de pilotos (D-7-01, ADR-0038 §1)
-- ============================================================

-- Substitui a guarda de 0038 (cisco_ios_xe/fortios) para admitir RouterOS.
-- vlan passa a aceitar cisco_ios_xe OU routeros; firewall_policy permanece
-- exclusiva de fortios (inalterado).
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Trigger já existe (0038, automation_playbook_pilot_scope) e referencia esta
-- função por nome; CREATE OR REPLACE basta, sem recriar o trigger.
