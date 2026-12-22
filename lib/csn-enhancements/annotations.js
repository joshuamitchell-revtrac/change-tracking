const cds = require('@sap/cds');
const LOG = cds.log('change-tracking');
const DEBUG = cds.debug('change-tracking');

/**
 * Add side effects annotations for actions to refresh the changes association.
 */
function addSideEffects(entity, entityName, hierarchyMap, model) {
  const isRootEntity = !hierarchyMap.has(entityName);

  // If not a root entity, find the association back to the parent: `<composition>.<backlink> = $self`
  let parentAssociationName = null;
  if (!isRootEntity) {
    const { parent, compositionField } = hierarchyMap.get(entityName);
    const on = model.definitions[parent].elements[compositionField].on;
    parentAssociationName = on?.find((x) => x.ref?.length === 2 && x.ref[0] === compositionField)?.ref[1];
    // Nothing to refresh if the parent cannot be reached or shows no changes
    if (!model.definitions[entity.elements[parentAssociationName]?.target]?.elements.changes) return;
  }

  for (const se of Object.values(entity.actions)) {
    const target = isRootEntity ? 'TargetProperties' : 'TargetEntities';
    const sideEffectAttr = se[`@Common.SideEffects.${target}`];
    const property = isRootEntity ? 'changes' : { '=': `${parentAssociationName}.changes` };
    if (sideEffectAttr?.length >= 0) {
      sideEffectAttr.findIndex((item) => (item['='] ? item['='] : item) === (property['='] ? property['='] : property)) === -1 && sideEffectAttr.push(property);
    } else {
      se[`@Common.SideEffects.${target}`] = [property];
    }
  }
}

function addUIFacet(entity, m) {
  const { 'sap.changelog.aspect': aspect } = m.definitions;
  const {
    '@UI.Facets': [facet]
  } = aspect;
  if (entity['@changelog.disable_facet'] !== undefined) {
    LOG.warn(
      `@changelog.disable_facet is deprecated! You can just define your own Facet for the changes association or annotate the changes association on ${entity.name} with not readable via @Capabilities.NavigationRestrictions.RestrictedProperties`
    );
  }

  let facets = entity['@UI.Facets'];

  if (!facets) {
    DEBUG?.(`${entity.name} does not have a @UI.Facets annotation and thus the change tracking section is not added.`);
  }
  // Add UI.Facet for Change History List
  if (
    facets &&
    !entity['@changelog.disable_facet'] &&
    !hasFacetForComp('changes', entity['@UI.Facets']) &&
    !entity['@Capabilities.NavigationRestrictions.RestrictedProperties']?.some((restriction) => restriction.NavigationProperty?.['='] === 'changes' && restriction.ReadRestrictions?.Readable === false)
  ) {
    // UI.Hidden is only for ensuring changes are not shown in draft
    // When draft is not given, this would cause a compiler crash
    // Clone the facet so the shared template is never mutated
    const entityFacet = { ...facet };
    if (!entity['@odata.draft.enabled']) {
      delete entityFacet['@UI.Hidden'];
    }
    facets.push(entityFacet);
  }
}

/**
 * Check if a facet already exists for the changes composition.
 */
function hasFacetForComp(compName, facets) {
  return facets.some((f) => (f.Target && f.Target.startsWith(`${compName}/`)) || (f.Facets && hasFacetForComp(compName, f.Facets)));
}

module.exports = {
  addSideEffects,
  addUIFacet
};
