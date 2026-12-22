const cds = require('@sap/cds');

const { collectEntities } = require('./utils/entity-collector.js');
const { setSkipSessionVariables, resetSkipSessionVariables, resetAutoSkipForServiceEntity } = require('./utils/session-variables.js');

/**
 * Register db handlers for setting/resetting session variables on INSERT/UPSERT/UPDATE/DELETE.
 * The handler runs in front of the database's own ones, so that the variables are also reset
 * when the write fails and the transaction goes on.
 */
function registerSessionVariableHandlers() {
  cds.db?.prepend(() => {
    cds.db.on(['INSERT', 'UPSERT', 'UPDATE', 'DELETE'], async (req, next) => {
      _setSkipVariables(req);
      let result;
      try {
        result = await next();
      } catch (err) {
        // On PostgreSQL a failed write aborts the transaction: the reset fails as well, and the rollback undoes the variables
        await _resetSkipVariables(req).catch(() => {});
        throw err;
      }
      await _resetSkipVariables(req);
      return result;
    });
  });
}

function _setSkipVariables(req) {
  if (!req._tx?.dbc) return; // check for existing db connection
  const model = cds.context?.model ?? cds.model;
  const collectedEntities = model.collectEntities || (model.collectEntities = collectEntities(model).collectedEntities);
  if (!req.target || req.target.name.endsWith('.drafts')) return;
  const srv = req.target._service;
  if (!srv) return;
  setSkipSessionVariables(req, srv, collectedEntities);
}

async function _resetSkipVariables(req) {
  // Reset auto-skip variable if it was set
  if (req._ctAutoSkipEntity) {
    const autoSkipEntity = req._ctAutoSkipEntity;
    delete req._ctAutoSkipEntity;
    return resetAutoSkipForServiceEntity(req, autoSkipEntity);
  }
  return resetSkipSessionVariables(req);
}

module.exports = { registerSessionVariableHandlers };
