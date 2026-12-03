function salvarVersaoNoDrive() {
  const PASTA_ID = "1jnUtoYNj4QBAyYaLCXoFExdDEObgJf6y";
  const SCRIPT_ID = ScriptApp.getScriptId();

  const url = `https://script.googleapis.com/v1/projects/${SCRIPT_ID}/content`;
  const response = UrlFetchApp.fetch(url, {
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });

  if (response.getResponseCode() !== 200) {
    throw new Error("Erro ao ler script: " + response.getContentText());
  }

  const files = JSON.parse(response.getContentText()).files;

  let conteudoCompleto = "";
  files.forEach(f => {
    conteudoCompleto += `========================================\n`;
    conteudoCompleto += `ARQUIVO: ${f.name} (${f.type})\n`;
    conteudoCompleto += `========================================\n\n`;
    conteudoCompleto += `${f.source}\n\n`;
  });

  const hashAtual = Utilities.base64Encode(
    Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, conteudoCompleto)
  );

  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("ULTIMO_HASH") === hashAtual) {
    Logger.log("Nenhuma alteração detectada.");
    return;
  }

  const versao = Number(props.getProperty("VERSAO_ATUAL") || 0) + 1;
  const dataFormatada = Utilities.formatDate(new Date(), "GMT-4", "yyyy-MM-dd_HH-mm");
  const nomeDoc = `Backup_Script_v${versao}_${dataFormatada}`;

  const doc = DocumentApp.create(nomeDoc);
  doc.getBody().setText(conteudoCompleto);
  doc.saveAndClose();

  const arquivo = DriveApp.getFileById(doc.getId());
  const pasta = DriveApp.getFolderById(PASTA_ID);
  arquivo.moveTo(pasta);

  props.setProperty("ULTIMO_HASH", hashAtual);
  props.setProperty("VERSAO_ATUAL", String(versao));

  Logger.log(`Salvo com sucesso: ${nomeDoc}`);
}
