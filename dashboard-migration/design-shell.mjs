// The public dashboard retains its original IDs, event handlers, and role guards.
// Only shared visual markup is changed here. Photographs are from the supplied
// Mecuzi Digital Farm presentation's existing Canva image assets.
export function refineShell(html) {
  const replace = (from,to) => {
    if (!html.includes(from)) throw new Error('Design shell anchor missing: ' + from.slice(0,80));
    html = html.replace(from,to);
  };
  replace('<title>Mecuzi Farm Management System — Fundação Tzu Chi Moçambique</title>','<title>TCMS3 — Farm Management</title>');
  replace('<span class="brand-app-name" data-i18n="app.title">Mecuzi Farm Management</span>','<span class="brand-app-name" data-i18n="app.title">TCMS3 — Farm Management</span>');
  replace('<span class="brand-foundation-sub" data-i18n="app.subtitle">Fundação Tzu Chi Moçambique</span>','');
  replace('<span style="font-size: 10px; color: var(--color-text-muted); margin-right: 0.3rem;" data-i18n="app.role_label">PAPEL</span>','');
  replace('<span style="font-size: 10px; color: var(--color-text-muted); margin-right: 0.3rem;" data-i18n="app.lang_label">IDIOMA</span>','');
  replace('<option value="pt-MZ">PT (Moçambique)</option>','<option value="pt-MZ">PT</option>');
  replace('<option value="en-GB">EN (UK)</option>','<option value="en-GB">EN</option>');
  replace('<option value="zh-TW">中文 (繁體)</option>','<option value="zh-TW">繁中</option>');
  replace('<button class="btn-copilot" id="openCopilotBtn">\n          <span data-i18n="app.copilot_btn">Assistente AI</span>\n        </button>','<button type="button" class="btn-copilot" id="openCopilotBtn" aria-label="AI assistant — unavailable" disabled><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z"/><path d="M20 2v4m-2-2h4"/></svg></button>');
  replace('<a href="#" class="brand-lockup">','<a href="#" class="brand-lockup" title="Tzu Chi Foundation Mozambique">');
  replace('<img src="images/cashew-leaf-thumb.png" alt="Leaf Motif" class="sidebar-leaf-motif">','');
  replace('<img src="images/cashew-leaf-main.png" alt="Watermark Leaf" class="leaf-watermark-bg">','');
  replace('<img src="images/cashews-thumb.png" alt="Cashew Crop Mecuzi" class="hero-image-crop">','');
  // Replace redundant footer title/description with the location alone.
  html=html.replace(/<div class="sidebar-footer-card">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/,'<div class="sidebar-footer-card"><span data-i18n="design.location">Mecuzi · Mozambique</span></div></div>');
  replace('<span class="sidebar-access-icon" aria-hidden="true">盾</span>','<span class="sidebar-access-icon" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/></svg></span>');
  replace('<span class="alert-count-badge" id="alertCountBadge">—</span>','<span class="alert-bar-label" data-i18n="design.climate_alerts">Climate alerts</span><span class="alert-count-badge" id="alertCountBadge">—</span>');
  replace('id="toggleAlertsBtn" type="button" title="Expandir/Recolher"','id="toggleAlertsBtn" type="button" aria-expanded="false" aria-controls="alertCardsGrid" title="Expandir/Recolher"');
  // Put verified controls together on the graphic header, not in separate full-width rows.
  const toolbar='<div class="migration-banner" id="migrationBanner">Verified records</div><label id="ownerRoleWrap" hidden><span id="ownerRoleLabel">Module administrator view</span><select class="form-control" id="ownerRoleSelect"></select></label><button id="refreshRecords" type="button" class="btn btn-secondary btn-sm" style="margin:0 0 1rem" hidden>Refresh verified records</button>';
  replace(toolbar,'');
  replace('<p id="heroBannerSubtitle">—</p>','');
  replace('</h1>\n          \n        </div>','</h1>\n        </div>\n        <div class="hero-actions"><label id="ownerRoleWrap" hidden><span class="visually-hidden" id="ownerRoleLabel">Module administrator view</span><select class="form-control" id="ownerRoleSelect"></select></label><button id="refreshRecords" type="button" class="btn btn-primary btn-sm" hidden>Refresh</button></div>');
  replace('</section>\n\n      <!-- Top Horizontal Critical Alert Bar','</section>\n      <div class="migration-banner" id="migrationBanner">Verified records</div>\n\n      <!-- Top Horizontal Critical Alert Bar');
  // Climate summary is still accessible in Administration, below the employee table.
  replace('<div id="admClimateSummary"><!-- Aggregate climate risk summary --></div>','');
  replace('</tbody>\n              </table>\n            </div>\n          </div>\n        </div>\n\n        <!-- Tab 2: Roles & Fields Metadata -->','</tbody>\n              </table>\n            </div>\n          </div>\n          <section id="admClimateSummary" class="card climate-summary" hidden></section>\n        </div>\n\n        <!-- Tab 2: Roles & Fields Metadata -->');
  replace('class="btn btn-primary" id="securePortalLink"','class="btn btn-primary arrow-action" id="securePortalLink"');
  replace('<div class="copilot-drawer" id="copilotDrawer">','<div class="copilot-drawer" id="copilotDrawer" hidden inert aria-hidden="true">');
  replace('<div class="copilot-overlay" id="copilotOverlay"','<div class="copilot-overlay" id="copilotOverlay" hidden inert aria-hidden="true"');
  replace('<script src="js/dashboard-ui.js"></script>','<script src="js/dashboard-ui.js"></script><script src="js/design-ui.js"></script><script src="js/role-catalog.js"></script><script src="js/role-profiles.js"></script><script src="js/role-workspaces.js"></script><script src="js/staff-directory.js"></script><script src="js/workspace-v2.js"></script><script src="js/workspaces-phase3.js"></script>');
  return html;
}
