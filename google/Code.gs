/** @OnlyCurrentDoc */
// Verbindungsstueck Online-Tagesnachweis: nimmt Eintraege der Seite an und schreibt sie in diese Tabelle.
// Blaetter: Personen (Schluessel | Name | Art | Zeitkonto Std. | Stand nach Monat | volljaehrig ab), Eintraege, Abgesendet, Freigabe.
// Monat wieder freigeben = Zeile in "Abgesendet" loeschen. Kuenftige Tage eines Monats eintragbar machen = Zeile mit dem Monat (JJJJ-MM) in "Freigabe".
// Jugendliche: in "volljaehrig ab" das Datum des 18. Geburtstags (TT.MM.JJJJ); bis dahin gelten die Jugendregeln.
// Einmalig im Editor ausfuehren nach Aenderungen an den Spalten ist NICHT noetig: blatt() traegt neue Spalten selbst nach.
// abkuerzung: kein Schutz gegen massenhaftes Ausprobieren von Schluesseln; nachruesten, falls die Adresse missbraucht wird.
var TAET = ['Kasse und Aufsicht', 'Handwerkliches', 'Büro', 'Veranstaltung', 'Sonstige'];
var ARTEN = ['Arbeit', 'Urlaub', 'Krankheit', 'Arbeitszeitausgleich'];
var TZ = 'Europe/Berlin';
// Gesetzliche Grenzen: stufen = [Arbeitszeit ueber Std., Pause Min.], max = Std. Arbeit am Tag, ruhe = Std. zwischen zwei Arbeitstagen.
// Erwachsene: ArbZG Paragraf 3, 4, 5. Jugendliche: JArbSchG Paragraf 8, 11, 13. Dieselben zwei Funktionen stehen in index.html.
function regeln(jung) { return jung ? {stufen: [[6, 60], [4.5, 30]], max: 8, ruhe: 12} : {stufen: [[9, 45], [6, 30]], max: 10, ruhe: 11}; }
// Arbeitszeit in Std. nach Pausenabzug. Die Luecke zwischen zwei Arbeitszeiten zaehlt als Pause. Es wird nie mehr abgezogen, als die Grenze verlangt.
function netto(x, R) {
  var p = (min(x.e) - min(x.b) + (x.b2 ? min(x.e2) - min(x.b2) : 0)) / 60, luecke = x.b2 ? min(x.b2) - min(x.e) : 0, deckel = Infinity;
  for (var i = 0; i < R.stufen.length; i++) {
    var w = Math.min(p - Math.max(0, R.stufen[i][1] - luecke) / 60, deckel);
    if (w > R.stufen[i][0]) return w;
    deckel = R.stufen[i][0];
  }
  return Math.min(p, deckel);
}
function neben(dat, n) { var x = new Date(dat + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function iso(t) { var m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t || ''); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : (/^\d{4}-\d{2}-\d{2}$/.test(t || '') ? t : ''); }

function blatt(name, kopf) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, s.getMaxRows(), kopf.length).setNumberFormat('@'); // alles als Text, sonst macht Google aus "09:00" eine Zahl
    s.getRange(1, 1, 1, kopf.length).setValues([kopf]).setFontWeight('bold');
    s.setFrozenRows(1);
  } else if (s.getRange(1, kopf.length).getDisplayValue() !== kopf[kopf.length - 1]) { // neue Spalten nachtragen
    s.getRange(1, 1, s.getMaxRows(), kopf.length).setNumberFormat('@');
    s.getRange(1, 1, 1, kopf.length).setValues([kopf]).setFontWeight('bold');
  }
  return s;
}
function zeilen(s) { return s.getLastRow() < 2 ? [] : s.getRange(2, 1, s.getLastRow() - 1, s.getLastColumn()).getDisplayValues(); }
function min(t) { var p = t.split(':'); return p[0] * 60 + +p[1]; }
function zeitOk(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
function datumOk(d, ym) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d.slice(0, 7) !== ym) return false;
  var x = new Date(d + 'T12:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === d;
}
function monatOk(ym) { // nur laufender Monat und Vormonat
  var j = new Date(), v = new Date(j.getFullYear(), j.getMonth() - 1, 15);
  return ym === Utilities.formatDate(j, TZ, 'yyyy-MM') || ym === Utilities.formatDate(v, TZ, 'yyyy-MM');
}

function doPost(e) {
  var out = {ok: false}, lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var d = JSON.parse(e.postData.contents), k = String(d.k || ''), ym = String(d.ym || '');
    if (!/^[a-z0-9]{4,12}$/.test(k)) throw new Error('link');
    var P = blatt('Personen', ['Schlüssel', 'Name', 'Art', 'Zeitkonto Std.', 'Stand nach Monat', 'volljährig ab']);
    var p = zeilen(P).filter(function (r) { return r[0] === k; })[0];
    if (!p) throw new Error('link');
    if (!monatOk(ym)) throw new Error('monat');
    var E = blatt('Einträge', ['Schlüssel', 'Name', 'Datum', 'Beginn', 'Ende', 'Tätigkeit', 'Geändert', 'Beginn 2', 'Ende 2', 'Tagesart', 'Pause Min.', 'Stunden']);
    var A = blatt('Abgesendet', ['Schlüssel', 'Name', 'Monat', 'Abgesendet am']);
    var zu = zeilen(A).filter(function (r) { return r[0] === k && r[2] === ym; })[0];
    var F = blatt('Freigabe', ['Monat', 'Freigegeben am']);
    var frei = zeilen(F).some(function (r) { return r[0] === ym; });
    var jetzt = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy HH:mm'), heute = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var vollj = iso(p[5]), R = function (dat) { return regeln(vollj && dat < vollj); };
    var alle = zeilen(E), zeileVon = function (dat) { for (var i = 0; i < alle.length; i++) if (alle[i][0] === k && alle[i][2] === dat) return i + 2; return 0; };

    if (d.a !== 'laden' && zu) throw new Error('gesperrt');
    if (d.a === 'speichern') {
      if (!Array.isArray(d.tage) || !d.tage.length || d.tage.length > 31) throw new Error('eingabe');
      var art = d.art === undefined ? 'Arbeit' : String(d.art), x = {b: '', e: '', t: '', b2: '', e2: ''};
      if (ARTEN.indexOf(art) < 0) throw new Error('eingabe');
      if (art === 'Arbeit') {
        x = {b: String(d.b), e: String(d.e), t: d.t, b2: String(d.b2 || ''), e2: String(d.e2 || '')}; // b2/e2: zweite Arbeitszeit am selben Tag, freiwillig
        if (!zeitOk(x.b) || !zeitOk(x.e) || min(x.e) <= min(x.b) || TAET.indexOf(x.t) < 0) throw new Error('eingabe');
        if ((x.b2 || x.e2) && (!zeitOk(x.b2) || !zeitOk(x.e2) || min(x.b2) < min(x.e) || min(x.e2) <= min(x.b2))) throw new Error('eingabe');
      }
      d.tage.forEach(function (dat) { if (!datumOk(dat, ym)) throw new Error('eingabe'); if (dat > heute && !frei) throw new Error('zukunft'); });
      // Arbeitszeiten je Tag (Minuten ab Mitternacht) dieser Person, mit den neuen Tagen schon eingesetzt: fuer die Ruhezeit
      var zeiten = {};
      alle.forEach(function (r) { if (r[0] === k && r[3] && (r[9] || 'Arbeit') === 'Arbeit') zeiten[r[2]] = [min(r[3]), min(r[8] || r[4])]; });
      d.tage.forEach(function (dat) { if (art === 'Arbeit') zeiten[dat] = [min(x.b), min(x.e2 || x.e)]; else delete zeiten[dat]; });
      if (art === 'Arbeit') d.tage.forEach(function (dat) {
        var G = R(dat), v = zeiten[neben(dat, -1)], n = zeiten[neben(dat, 1)];
        if (netto(x, G) > G.max) throw new Error('max');
        if (v && 1440 - v[1] + zeiten[dat][0] < G.ruhe * 60) throw new Error('ruhe');
        if (n && 1440 - zeiten[dat][1] + n[0] < R(neben(dat, 1)).ruhe * 60) throw new Error('ruhe');
      });
      d.tage.forEach(function (dat) {
        var z = zeileVon(dat), w = [k, p[1], dat, x.b, x.e, x.t, jetzt, x.b2, x.e2, art, '', ''];
        if (art === 'Arbeit') { var h = netto(x, R(dat)), anw = (min(x.e) - min(x.b) + (x.b2 ? min(x.e2) - min(x.b2) : 0)) / 60; w[10] = String(Math.round((anw - h) * 60)); w[11] = h.toFixed(2).replace('.', ','); }
        if (z) E.getRange(z, 1, 1, 12).setValues([w]); else { E.appendRow(w); alle.push(w); }
      });
    } else if (d.a === 'loeschen') {
      if (!datumOk(String(d.datum), ym)) throw new Error('eingabe');
      var z = zeileVon(d.datum); if (z) E.deleteRow(z);
    } else if (d.a === 'absenden') {
      A.appendRow([k, p[1], ym, jetzt]); zu = [k, p[1], ym, jetzt];
    } else if (d.a !== 'laden') throw new Error('eingabe');

    var ein = {};
    zeilen(E).forEach(function (r) { if (r[0] === k && r[2].slice(0, 7) === ym) { var x = {b: r[3], e: r[4], t: r[5], art: r[9] || 'Arbeit'}; if (r[7]) { x.b2 = r[7]; x.e2 = r[8]; } ein[r[2]] = x; } });
    out = {ok: true, name: p[1], art: p[2], eintraege: ein, gesendet: zu ? zu[3] : null, heute: heute, frei: frei, vollj: vollj || null};
    // Zeitkonto-Stand fuer Minijob und Festangestellte (Stand nach Matthias' Kontrolle): wird von Hand aus dem Zeitkonto uebertragen (Spalte D Stunden, E Monat JJJJ-MM), das Skript liest nur
    if ((p[2] === 'Minijob' || p[2] === 'Festangestellt') && p[3] && /^\d{4}-\d{2}$/.test(p[4] || '')) out.konto = {std: p[3], bis: p[4]};
  } catch (err) { out.fehler = String(err.message); }
  finally { try { lock.releaseLock(); } catch (x) {} }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('bereit'); }
// Einmalig im Editor ausfuehren: legt drei erfundene Personen an (nur fuer das Muster).
function musterPersonen() {
  var P = blatt('Personen', ['Schlüssel', 'Name', 'Art']);
  if (P.getLastRow() < 2) [['k7m2', 'Max Mustermann', 'Minijob'], ['r4t9', 'Erika Beispiel', 'AGH'], ['w3x8', 'Jonas Probe', 'Sozialstunden']].forEach(function (r) { P.appendRow(r); });
}
