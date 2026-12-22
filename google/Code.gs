/** @OnlyCurrentDoc */
// Verbindungsstueck Online-Tagesnachweis: nimmt Eintraege der Seite an und schreibt sie in diese Tabelle.
// Blaetter: Personen (Schluessel | Name | Art | Zeitkonto Std. | Stand nach Monat), Eintraege, Abgesendet. Monat wieder freigeben = Zeile in "Abgesendet" loeschen.
// Einmalig im Editor ausfuehren nach Aenderungen an den Spalten ist NICHT noetig: blatt() traegt neue Spalten selbst nach.
// abkuerzung: kein Schutz gegen massenhaftes Ausprobieren von Schluesseln; nachruesten, falls die Adresse missbraucht wird.
var TAET = ['Kasse und Aufsicht', 'Handwerkliches', 'Büro', 'Veranstaltung', 'Sonstige'];
var TZ = 'Europe/Berlin';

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
    var P = blatt('Personen', ['Schlüssel', 'Name', 'Art', 'Zeitkonto Std.', 'Stand nach Monat']);
    var p = zeilen(P).filter(function (r) { return r[0] === k; })[0];
    if (!p) throw new Error('link');
    if (!monatOk(ym)) throw new Error('monat');
    var E = blatt('Einträge', ['Schlüssel', 'Name', 'Datum', 'Beginn', 'Ende', 'Tätigkeit', 'Geändert', 'Beginn 2', 'Ende 2']);
    var A = blatt('Abgesendet', ['Schlüssel', 'Name', 'Monat', 'Abgesendet am']);
    var zu = zeilen(A).filter(function (r) { return r[0] === k && r[2] === ym; })[0];
    var jetzt = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy HH:mm');
    var alle = zeilen(E), zeileVon = function (dat) { for (var i = 0; i < alle.length; i++) if (alle[i][0] === k && alle[i][2] === dat) return i + 2; return 0; };

    if (d.a !== 'laden' && zu) throw new Error('gesperrt');
    if (d.a === 'speichern') {
      if (!Array.isArray(d.tage) || !d.tage.length || d.tage.length > 31) throw new Error('eingabe');
      if (!zeitOk(d.b) || !zeitOk(d.e) || min(d.e) <= min(d.b) || TAET.indexOf(d.t) < 0) throw new Error('eingabe');
      var b2 = String(d.b2 || ''), e2 = String(d.e2 || ''); // zweite Arbeitszeit am selben Tag, freiwillig
      if ((b2 || e2) && (!zeitOk(b2) || !zeitOk(e2) || min(b2) < min(d.e) || min(e2) <= min(b2))) throw new Error('eingabe');
      d.tage.forEach(function (dat) { if (!datumOk(dat, ym)) throw new Error('eingabe'); });
      d.tage.forEach(function (dat) {
        var z = zeileVon(dat), w = [k, p[1], dat, d.b, d.e, d.t, jetzt, b2, e2];
        if (z) E.getRange(z, 1, 1, 9).setValues([w]); else { E.appendRow(w); alle.push(w); }
      });
    } else if (d.a === 'loeschen') {
      if (!datumOk(String(d.datum), ym)) throw new Error('eingabe');
      var z = zeileVon(d.datum); if (z) E.deleteRow(z);
    } else if (d.a === 'absenden') {
      A.appendRow([k, p[1], ym, jetzt]); zu = [k, p[1], ym, jetzt];
    } else if (d.a !== 'laden') throw new Error('eingabe');

    var ein = {};
    zeilen(E).forEach(function (r) { if (r[0] === k && r[2].slice(0, 7) === ym) { var x = {b: r[3], e: r[4], t: r[5]}; if (r[7]) { x.b2 = r[7]; x.e2 = r[8]; } ein[r[2]] = x; } });
    out = {ok: true, name: p[1], art: p[2], eintraege: ein, gesendet: zu ? zu[3] : null};
    // Zeitkonto-Stand nur fuer Minijob: wird von Hand aus dem Zeitkonto uebertragen (Spalte D Stunden, E Monat JJJJ-MM), das Skript liest nur
    if (p[2] === 'Minijob' && p[3] && /^\d{4}-\d{2}$/.test(p[4] || '')) out.konto = {std: p[3], bis: p[4]};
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
