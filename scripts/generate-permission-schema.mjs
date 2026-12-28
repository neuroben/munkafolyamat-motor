import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PERMISSIONS = new Set(['hidden', 'read', 'write']);

const usage = () => {
  console.error(
    'Usage: node scripts/generate-permission-schema.mjs <template-draft.json> [rules-config.json]',
  );
};

const parseJsonFile = (filePath) => {
  const absolutePath = resolve(process.cwd(), filePath);
  return JSON.parse(readFileSync(absolutePath, 'utf8'));
};

const asArray = (value) => {
  if (value === '*' || typeof value === 'undefined') {
    return ['*'];
  }

  return Array.isArray(value) ? value : [value];
};

const ensurePermission = (value, context) => {
  if (!PERMISSIONS.has(value)) {
    throw new Error(`${context}: permission must be one of hidden/read/write.`);
  }

  return value;
};

const getTemplateFields = (templateDraft) => {
  const properties = templateDraft?.schema_json?.properties;

  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) {
    throw new Error('template-draft.schema_json.properties must be an object.');
  }

  return Object.keys(properties);
};

const getTemplateRoles = (templateDraft) => {
  if (!Array.isArray(templateDraft?.roles) || templateDraft.roles.length === 0) {
    throw new Error('template-draft.roles must be a non-empty array.');
  }

  return templateDraft.roles.map((role, index) => {
    const roleName = typeof role?.roleName === 'string' ? role.roleName.trim() : '';
    if (!roleName) {
      throw new Error(`template-draft.roles[${index}].roleName is required.`);
    }

    return roleName;
  });
};

const getTemplateStates = (templateDraft) => {
  if (!Array.isArray(templateDraft?.states) || templateDraft.states.length === 0) {
    throw new Error('template-draft.states must be a non-empty array.');
  }

  return templateDraft.states.map((state, index) => {
    const stateIndex = Number(state?.index);
    if (!Number.isInteger(stateIndex)) {
      throw new Error(`template-draft.states[${index}].index must be an integer.`);
    }

    return stateIndex;
  });
};

const expandValues = (requestedValues, allowedValues, label, ruleIndex) => {
  if (requestedValues.length === 1 && requestedValues[0] === '*') {
    return allowedValues;
  }

  return requestedValues.map((value) => {
    if (!allowedValues.includes(value)) {
      throw new Error(`rules.overrides[${ruleIndex}]: unknown ${label} "${value}".`);
    }

    return value;
  });
};

const buildBaseRuleMap = (roleNames, stateIndexes, fieldKeys, defaultPermission) => {
  const ruleMap = new Map();

  for (const roleName of roleNames) {
    for (const stateIndex of stateIndexes) {
      for (const fieldKey of fieldKeys) {
        ruleMap.set(`${roleName}::${stateIndex}::${fieldKey}`, defaultPermission);
      }
    }
  }

  return ruleMap;
};

const buildFieldRules = (roleNames, stateIndexes, fieldKeys, ruleMap) => {
  const fieldRules = [];

  for (const roleName of roleNames) {
    for (const stateIndex of stateIndexes) {
      for (const fieldKey of fieldKeys) {
        fieldRules.push({
          roleName,
          stateIndex,
          fieldKey,
          permission: ruleMap.get(`${roleName}::${stateIndex}::${fieldKey}`) ?? 'hidden',
        });
      }
    }
  }

  return fieldRules;
};

const buildRoleTransitionSettings = (roleNames, rawSettings) => {
  if (!Array.isArray(rawSettings)) {
    return [];
  }

  return rawSettings.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`role_transition_settings[${index}] must be an object.`);
    }

    const roleName = typeof item.roleName === 'string' ? item.roleName.trim() : '';
    if (!roleNames.includes(roleName)) {
      throw new Error(`role_transition_settings[${index}]: unknown roleName "${roleName}".`);
    }

    return {
      roleName,
      allowStatusJump: item.allowStatusJump === true,
    };
  });
};

const main = () => {
  const [, , templateDraftPath, rulesConfigPath] = process.argv;

  if (!templateDraftPath) {
    usage();
    process.exit(1);
  }

  const templateDraft = parseJsonFile(templateDraftPath);
  const rulesConfig = rulesConfigPath
    ? parseJsonFile(rulesConfigPath)
    : { defaultPermission: 'write', overrides: [] };

  const roleNames = getTemplateRoles(templateDraft);
  const stateIndexes = getTemplateStates(templateDraft);
  const fieldKeys = getTemplateFields(templateDraft);

  const defaultPermission = ensurePermission(
    rulesConfig.defaultPermission ?? 'write',
    'rules.defaultPermission',
  );
  const overrides = Array.isArray(rulesConfig.overrides) ? rulesConfig.overrides : [];
  const ruleMap = buildBaseRuleMap(roleNames, stateIndexes, fieldKeys, defaultPermission);

  overrides.forEach((override, ruleIndex) => {
    if (!override || typeof override !== 'object' || Array.isArray(override)) {
      throw new Error(`rules.overrides[${ruleIndex}] must be an object.`);
    }

    const permission = ensurePermission(
      override.permission,
      `rules.overrides[${ruleIndex}]`,
    );
    const resolvedRoleNames = expandValues(
      asArray(override.roleName),
      roleNames,
      'roleName',
      ruleIndex,
    );
    const resolvedStateIndexes = expandValues(
      asArray(override.stateIndex),
      stateIndexes,
      'stateIndex',
      ruleIndex,
    ).map((value) => Number(value));
    const resolvedFieldKeys = expandValues(
      asArray(override.fieldKey),
      fieldKeys,
      'fieldKey',
      ruleIndex,
    );

    for (const roleName of resolvedRoleNames) {
      for (const stateIndex of resolvedStateIndexes) {
        for (const fieldKey of resolvedFieldKeys) {
          ruleMap.set(`${roleName}::${stateIndex}::${fieldKey}`, permission);
        }
      }
    }
  });

  const permissionSchema = {
    template_id:
      typeof rulesConfig.template_id === 'string' ? rulesConfig.template_id : '',
    field_rules: buildFieldRules(roleNames, stateIndexes, fieldKeys, ruleMap),
    role_transition_settings: buildRoleTransitionSettings(roleNames, rulesConfig.role_transition_settings),
  };

  process.stdout.write(`${JSON.stringify(permissionSchema, null, 2)}\n`);
};

main();
