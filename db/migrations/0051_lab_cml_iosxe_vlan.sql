-- 0051 · F2 CML IOS-XE VLAN · lab_class lab_cml_iosxe_vlan (SC-CML-IOSXE-W).
--
-- Estende o piloto de laboratório (D-6-01) com classe dedicada ao nó IOS-XE
-- no CML. NÃO herda lab_rbac (ADR-0039: lab_rbac permanece exclusivo de
-- lab_routeros_vlan via resolverSodPolicy). Par vendor/classe cisco_ios_xe/vlan
-- já está no piloto (0044); aqui só a lab_class de inventário.
--
-- Sem IP/hostname/credencial; sem GRANT ao worker; sem nftables.

ALTER TABLE automation_inventory_binding
  DROP CONSTRAINT IF EXISTS ck_automation_inventory_binding_lab_class;

ALTER TABLE automation_inventory_binding
  ADD CONSTRAINT ck_automation_inventory_binding_lab_class
  CHECK (lab_class IN (
    'simulador_iosxe_vlan',
    'simulador_fortios_policy',
    'lab_routeros_vlan',
    -- F2 CML IOS-XE (SC-CML-IOSXE-W): nó real no lab CML; faixa VLAN 3100–3110
    -- em playbook HW (≠ simulador HTTP; ≠ RouterOS 3000–3010).
    'lab_cml_iosxe_vlan',
    -- Conjunto final do piloto (também em 0053): incluir aqui evita regressão
    -- se este arquivo for reaplicado após 0053 (DROP+ADD).
    'lab_fortios_address_object'
  ));

COMMENT ON CONSTRAINT ck_automation_inventory_binding_lab_class ON automation_inventory_binding IS
  'Piloto lab (D-6-01 + F2 CML + F2 Forti address): binding ativo nestas classes; ausência = alvo_nao_laboratorio (FR-117).';
