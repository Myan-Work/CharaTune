(() => {
  const STORAGE_KEY = "my-theme-songs-v1";
  const BACKGROUND_KEY = "charatune-background";
  const GROUPS_KEY = "charatune-groups";
  const cropAspect = 84 / 88;
  const colors = [
    { name: "ローズ", value: "#d97f88" },
    { name: "ブルー", value: "#79a9c5" },
    { name: "イエロー", value: "#e5bd63" },
    { name: "パープル", value: "#9a88b4" },
    { name: "グリーン", value: "#83ae87" },
    { name: "オレンジ", value: "#df9a65" }
  ];
  const $ = (selector) => document.querySelector(selector);
  const grid = $("#card-grid");
  const dialog = $("#editor-dialog");
  const cropDialog = $("#crop-dialog");
  const form = $("#character-form");
  const resultBox = $("#search-results");
  let characters = loadCharacters();
  let groups = loadGroups();
  let activeGroupId = null;
  let selectedColor = colors[0].value;
  let selectedSong = null;
  let editingId = null;
  let characterImage = null;
  let manualArtwork = null;
  let songRemoved = false;
  let crop = null;
  let cropRollback = null;
  let drag = null;
  let searchTimer = null;
  let searchController = null;
  let toastTimer = null;
  let draggedCharacterId = null;
  let cardPointerDrag = null;
  let editingGroupIds = new Set();

  function loadCharacters() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(saved)
        ? saved.filter((item) => item && typeof item.id === "string").map((item) => ({
            ...item,
            groupIds: Array.isArray(item.groupIds) ? item.groupIds.filter((id) => typeof id === "string") : []
          }))
        : [];
    } catch (error) {
      console.error("Could not load saved character cards:", error);
      return [];
    }
  }

  function saveCharacters() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(characters));
    } catch (error) {
      console.error("Could not save character cards:", error);
      showToast("保存できませんでした。画像を小さくして再度お試しください。");
    }
  }

  function loadGroups() {
    try {
      const saved = JSON.parse(localStorage.getItem(GROUPS_KEY) || "[]");
      return Array.isArray(saved)
        ? saved.filter((group) => group && typeof group.id === "string" && typeof group.name === "string")
        : [];
    } catch (error) {
      console.error("Could not load character groups:", error);
      return [];
    }
  }

  function saveGroups() {
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
    } catch (error) {
      console.error("Could not save character groups:", error);
      showToast("グループを保存できませんでした。");
    }
  }

  function getVisibleCharacters() {
    if (!activeGroupId) return characters;
    return characters.filter((character) => (character.groupIds || []).includes(activeGroupId));
  }

  function renderGroupControls() {
    const list = $("#group-list-checkboxes");
    list.replaceChildren();

    const allLabel = document.createElement("label");
    allLabel.className = "group-check";
    allLabel.classList.toggle("checked", activeGroupId === null);
    allLabel.innerHTML = `<input type="radio" name="active-group" value=""${activeGroupId === null ? " checked" : ""}><span>All</span>`;
    allLabel.querySelector("input").addEventListener("change", () => {
      activeGroupId = null;
      render();
      renderGroupControls();
    });
    list.append(allLabel);

    if (!groups.length) {
      const empty = document.createElement("span");
      empty.className = "group-empty";
      empty.textContent = "グループはまだありません";
      list.append(empty);
    } else {
      groups.forEach((group) => {
        const label = document.createElement("label");
        label.className = "group-check";
        label.classList.toggle("checked", activeGroupId === group.id);
        label.innerHTML = `<input type="radio" name="active-group" value="${escapeHtml(group.id)}"${activeGroupId === group.id ? " checked" : ""}><span>${escapeHtml(group.name)}</span><button class="group-delete" type="button" aria-label="${escapeHtml(group.name)}を削除">×</button>`;
        const radio = label.querySelector("input");
        radio.addEventListener("change", () => {
          activeGroupId = group.id;
          render();
          renderGroupControls();
        });
        label.querySelector(".group-delete").addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!window.confirm(`「${group.name}」グループを削除しますか？`)) return;
          groups = groups.filter((item) => item.id !== group.id);
          if (activeGroupId === group.id) activeGroupId = null;
          characters = characters.map((character) => ({
            ...character,
            groupIds: (character.groupIds || []).filter((id) => id !== group.id)
          }));
          saveGroups();
          saveCharacters();
          render();
          renderGroupControls();
          if (dialog.open) renderEditorGroups();
        });
        list.append(label);
      });
    }
    renderEditorGroups();
  }

  function renderEditorGroups() {
    const list = $("#editor-group-list");
    if (!list) return;
    list.replaceChildren();
    const selectedNames = [...editingGroupIds]
      .map((id) => groups.find((group) => group.id === id)?.name)
      .filter(Boolean);
    $("#editor-group-toggle-label").textContent = selectedNames.length
      ? selectedNames.join(" / ")
      : "グループを選択";
    if (!groups.length) {
      const empty = document.createElement("span");
      empty.className = "group-empty";
      empty.textContent = "グループを作成すると選択できます";
      list.append(empty);
      return;
    }
    groups.forEach((group) => {
      const label = document.createElement("label");
      label.className = "editor-group-check";
      label.classList.toggle("checked", editingGroupIds.has(group.id));
      label.innerHTML = `<input type="checkbox" value="${escapeHtml(group.id)}"${editingGroupIds.has(group.id) ? " checked" : ""}><span>${escapeHtml(group.name)}</span>`;
      const checkbox = label.querySelector("input");
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) editingGroupIds.add(group.id);
        else editingGroupIds.delete(group.id);
        label.classList.toggle("checked", checkbox.checked);
        const selectedNames = [...editingGroupIds]
          .map((id) => groups.find((item) => item.id === id)?.name)
          .filter(Boolean);
        $("#editor-group-toggle-label").textContent = selectedNames.length
          ? selectedNames.join(" / ")
          : "グループを選択";
      });
      list.append(label);
    });
  }

  function createGroup(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      showToast("グループ名を入力してください。");
      return null;
    }
    const duplicate = groups.find((group) => group.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase());
    if (duplicate) {
      showToast("同じ名前のグループがあります。");
      return duplicate;
    }
    const group = {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: trimmed
    };
    groups.push(group);
    saveGroups();
    renderGroupControls();
    showToast("グループを作成しました。");
    return group;
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
  }

  function render() {
    const visibleCharacters = getVisibleCharacters();
    $("#character-count").textContent = String(visibleCharacters.length).padStart(2, "0");
    $("#export-button").disabled = visibleCharacters.length === 0;
    $("#clear-button").hidden = visibleCharacters.length === 0;
    $("#empty-state").hidden = visibleCharacters.length > 0;
    if (visibleCharacters.length === 0) {
      const emptyState = $("#empty-state");
      const title = emptyState.querySelector("h3");
      const description = emptyState.querySelector("p");
      const addButton = $("#first-add-button");
      if (activeGroupId) {
        const activeGroup = groups.find((group) => group.id === activeGroupId);
        title.textContent = `「${activeGroup ? activeGroup.name : "選択中のグループ"}」に所属するキャラクターはいません。`;
        description.textContent = "別のグループを選択してください。";
        addButton.hidden = true;
      } else {
        title.textContent = "キャラごとのイメソンを記録・共有できるツール。";
        description.textContent = "下のボタンから最初の記録を作成してみましょう。";
        addButton.hidden = false;
      }
    }
    $("#group-filter-status").textContent = activeGroupId
      ? groups.find((group) => group.id === activeGroupId)?.name || "ALL CHARACTERS"
      : "ALL CHARACTERS";
    grid.replaceChildren();
    visibleCharacters.forEach((character) => {
      const card = document.createElement("article");
      card.className = "song-card";
      card.dataset.characterId = character.id;
      card.style.setProperty("--card-color", character.color || colors[0].value);
      const artwork = character.song && character.song.artwork;
      const song = character.song || {};
      const artworkMarkup = artwork
        ? `<img src="${escapeHtml(artwork)}" alt="${escapeHtml(song.title || "ジャケット画像")}" crossorigin="anonymous">`
        : `<div class="card-art-placeholder" aria-hidden="true">♫</div>`;
      const characterMarkup = character.image
        ? `<div class="card-character-window"><img class="card-character-bg" src="${escapeHtml(character.image)}" alt="" crossorigin="anonymous"></div>`
        : "";
      card.innerHTML = `
        <div class="card-art">
          ${artworkMarkup}
          <div class="card-actions">
            <button class="card-action edit-card" type="button" aria-label="編集">✎</button>
            <button class="card-action delete-card" type="button" aria-label="削除">×</button>
          </div>
        </div>
        <div class="card-info">
          ${characterMarkup}
          <div class="card-name-line">
            <span class="character-name">${escapeHtml(character.name)}</span>
            <span class="name-separator" aria-hidden="true">/</span>
            <span class="scenario-name">${escapeHtml(character.scenario || "")}</span>
          </div>
          <div class="song-name">${escapeHtml(song.title || "イメージソング未設定")}</div>
          <div class="artist-name">${escapeHtml(song.artist || "曲を追加して完成")}</div>
        </div>`;
      card.querySelector(".edit-card").addEventListener("click", () => openEditor(character));
      card.querySelector(".delete-card").addEventListener("click", () => deleteCharacter(character.id));
      grid.append(card);
      const characterWindow = card.querySelector(".card-character-window");
      if (characterWindow) {
        const bounds = characterWindow.getBoundingClientRect();
        characterWindow.querySelector("img").style.cssText = getCropImageStyles(character.crop, bounds.width, bounds.height);
      }
    });
  }

  function hexToHsl(hex) {
    const red = parseInt(hex.slice(1, 3), 16) / 255;
    const green = parseInt(hex.slice(3, 5), 16) / 255;
    const blue = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const delta = max - min;
    let hue = 0;
    let saturation = 0;
    const lightness = (max + min) / 2;
    if (delta) {
      saturation = delta / (1 - Math.abs(2 * lightness - 1));
      if (max === red) hue = ((green - blue) / delta) % 6;
      else if (max === green) hue = (blue - red) / delta + 2;
      else hue = (red - green) / delta + 4;
      hue = (hue * 60 + 360) % 360;
    }
    return [hue, saturation, lightness];
  }

  function hslToHex(hue, saturation, lightness) {
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const second = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
    const offset = lightness - chroma / 2;
    let rgb;
    if (hue < 60) rgb = [chroma, second, 0];
    else if (hue < 120) rgb = [second, chroma, 0];
    else if (hue < 180) rgb = [0, chroma, second];
    else if (hue < 240) rgb = [0, second, chroma];
    else if (hue < 300) rgb = [second, 0, chroma];
    else rgb = [chroma, 0, second];
    return `#${rgb.map((value) => Math.round((value + offset) * 255).toString(16).padStart(2, "0")).join("")}`;
  }

  function updateColorPicker(color) {
    selectedColor = color;
    const hue = Math.round(hexToHsl(color)[0]);
    $("#color-control").value = String(hue);
    $("#color-control").style.setProperty("--selected-hue", hue);
    $("#custom-color").value = color;
    const code = $("#theme-color-code");
    code.value = color.toUpperCase();
    code.classList.remove("invalid");
  }

  function normalizeHexCode(value) {
    const input = value.trim();
    const withHash = input.startsWith("#") ? input : `#${input}`;
    return /^#[0-9a-f]{6}$/i.test(withHash) ? withHash.toLowerCase() : null;
  }

  function getContrastTextColor(color) {
    const channels = color.match(/[0-9a-f]{2}/gi).map((channel) => parseInt(channel, 16) / 255);
    const luminance = channels
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const darkContrast = (luminance + 0.05) / (0.0056 + 0.05);
    const lightContrast = 1.05 / (luminance + 0.05);
    return darkContrast >= lightContrast ? "#111" : "#fff";
  }

  function applyBackground(color, save = false) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    document.documentElement.style.setProperty("--paper", color);
    document.documentElement.style.setProperty("--page-ink", getContrastTextColor(color));
    $("#background-color").value = color;
    $("#theme-meta").setAttribute("content", color);
    if (save) {
      try {
        localStorage.setItem(BACKGROUND_KEY, color);
      } catch (error) {
        console.error("Could not save background color:", error);
      }
    }
  }

  function loadBackground() {
    try {
      return localStorage.getItem(BACKGROUND_KEY) || "#d2f758";
    } catch (error) {
      return "#d2f758";
    }
  }

  function getCropImageStyles(value, frameWidth = 84, frameHeight = 88) {
    if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)
      || !Number.isFinite(value.width) || !Number.isFinite(value.height)
      || value.width <= 0 || value.height <= 0) {
      return `left:0;top:0;width:${frameWidth}px;height:${frameHeight}px;object-fit:cover`;
    }
    return `left:${-frameWidth * value.x / value.width}px;top:${-frameHeight * value.y / value.height}px;width:${frameWidth / value.width}px;height:${frameHeight / value.height}px;object-fit:fill`;
  }

  function defaultCrop(width, height) {
    const imageAspect = width / height;
    let cropWidth = 1;
    let cropHeight = 1;
    if (imageAspect > cropAspect) cropWidth = cropAspect / imageAspect;
    else cropHeight = imageAspect / cropAspect;
    return {
      x: (1 - cropWidth) / 2,
      y: (1 - cropHeight) / 2,
      width: cropWidth,
      height: cropHeight
    };
  }

  function changeHue(value) {
    const [, saturation, lightness] = hexToHsl(selectedColor);
    updateColorPicker(hslToHex(Number(value), saturation, lightness));
  }

  function resetSongSearch() {
    if (searchController) searchController.abort();
    searchController = null;
    $("#song-query").value = "";
    resultBox.innerHTML = "";
    resultBox.dataset.state = "";
  }

  function requestJsonp(url, signal) {
    return new Promise((resolve, reject) => {
      const callbackName = `themeSongSearch${Date.now()}${Math.random().toString(36).slice(2)}`;
      const script = document.createElement("script");
      let settled = false;
      const timeout = setTimeout(() => finish(new Error("Catalog search timed out.")), 15000);

      function finish(error, data) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
        script.remove();
        delete window[callbackName];
        if (error) reject(error);
        else resolve(data);
      }

      function abort() {
        const error = new Error("Catalog search was cancelled.");
        error.name = "AbortError";
        finish(error);
      }

      window[callbackName] = (data) => finish(null, data);
      script.onerror = () => finish(new Error("Catalog search script could not be loaded."));
      signal.addEventListener("abort", abort, { once: true });
      script.src = `${url}&callback=${callbackName}`;
      document.head.append(script);
      if (signal.aborted) abort();
    });
  }

  function setSong(song) {
    selectedSong = song;
    songRemoved = false;
    const preview = $("#selected-song");
    preview.hidden = false;
    preview.innerHTML = `
      ${song.artwork ? `<img src="${escapeHtml(song.artwork)}" alt="">` : '<div class="selected-song-placeholder">♫</div>'}
      <div><strong>${escapeHtml(song.title)}</strong><span>${escapeHtml(song.artist)}</span></div>
      <button class="remove-selected-song" type="button" aria-label="選択した曲を外す">×</button>`;
    preview.querySelector(".remove-selected-song").addEventListener("click", () => {
      clearSong();
      $("#manual-title").value = "";
      $("#manual-artist").value = "";
    });
  }

  function clearSong() {
    selectedSong = null;
    songRemoved = true;
    $("#selected-song").hidden = true;
    $("#selected-song").replaceChildren();
  }

  function switchSongTab(manual) {
    if (manual) {
      $("#manual-title").value = selectedSong ? selectedSong.title || "" : "";
      $("#manual-artist").value = selectedSong ? selectedSong.artist || "" : "";
      if (!manualArtwork && selectedSong && selectedSong.artwork) manualArtwork = selectedSong.artwork;
      updateManualPreview();
    }
    $("#search-tab").classList.toggle("active", !manual);
    $("#manual-tab").classList.toggle("active", manual);
    $("#search-tab").setAttribute("aria-selected", String(!manual));
    $("#manual-tab").setAttribute("aria-selected", String(manual));
    $("#search-panel").hidden = manual;
    $("#manual-panel").hidden = !manual;
  }

  function openEditor(character) {
    editingId = character ? character.id : null;
    editingGroupIds = new Set(character && Array.isArray(character.groupIds) ? character.groupIds : []);
    const editorPopover = $("#editor-group-popover");
    if (editorPopover) editorPopover.hidden = true;
    $("#editor-group-toggle").setAttribute("aria-expanded", "false");
    form.reset();
    selectedColor = character && character.color ? character.color : colors[0].value;
    characterImage = character ? character.image || null : null;
    manualArtwork = character && character.song && character.song.manualArtwork ? character.song.manualArtwork : null;
    crop = character && character.crop && Number.isFinite(character.crop.width) && Number.isFinite(character.crop.height)
      ? { ...character.crop }
      : null;
    clearSong();
    if (character && character.song) setSong({ ...character.song });
    resetSongSearch();
    switchSongTab(false);
    $("#editor-title").textContent = editingId ? "カードを編集" : "キャラクターを追加";
    $("#save-button").innerHTML = editingId ? '変更を保存 <span aria-hidden="true">→</span>' : 'カードを追加 <span aria-hidden="true">→</span>';
    $("#character-name").value = character ? character.name : "";
    $("#scenario-name").value = character ? character.scenario || "" : "";
    updateManualPreview();
    updateColorPicker(selectedColor);
    renderEditorGroups();
    dialog.showModal();
    updateImagePreview();
    setTimeout(() => $("#character-name").focus(), 0);
  }

  function updateCropPreview() {
    const image = $("#crop-image");
    if (!characterImage) {
      image.removeAttribute("src");
      $("#crop-selection").style.display = "none";
      $("#apply-crop").disabled = true;
      crop = null;
      return;
    }
    const render = () => {
      const bounds = getCropImageBounds();
      if (!bounds.width || !bounds.height) return;
      if (!crop) crop = defaultCrop(bounds.width, bounds.height);
      const selection = $("#crop-selection");
      selection.style.display = "block";
      selection.style.left = `${bounds.left + crop.x * bounds.width}px`;
      selection.style.top = `${bounds.top + crop.y * bounds.height}px`;
      selection.style.width = `${crop.width * bounds.width}px`;
      selection.style.height = `${crop.height * bounds.height}px`;
      selection.setAttribute("aria-valuetext", `横 ${Math.round(crop.x * 100)}%、縦 ${Math.round(crop.y * 100)}%`);
      selection.setAttribute("aria-valuenow", String(Math.round(crop.x * 100)));
      $("#crop-coordinates").textContent = `位置 ${Math.round(crop.x * 100)}% / ${Math.round(crop.y * 100)}%`;
      $("#apply-crop").disabled = false;
    };
    if (image.src !== characterImage) {
      const source = characterImage;
      image.onload = () => {
        if (characterImage === source) render();
      };
      image.onerror = () => {
        $("#apply-crop").disabled = true;
        showToast("画像をプレビューできませんでした。別の画像をお試しください。");
      };
      image.src = source;
    } else if (image.complete && image.naturalWidth) {
      render();
    }
  }

  function updateImagePreview() {
    const preview = $("#character-image-preview");
    const thumbnail = $("#character-image-thumbnail");
    if (!characterImage) {
      preview.hidden = true;
      thumbnail.removeAttribute("src");
      return;
    }
    preview.hidden = false;
    thumbnail.src = characterImage;
    thumbnail.setAttribute("style", getCropImageStyles(crop, 63, 66));
  }

  function openCropDialog(rollback) {
    if (!characterImage) return;
    cropRollback = rollback || {
      image: characterImage,
      crop: crop ? { ...crop } : null
    };
    $("#apply-crop").disabled = true;
    cropDialog.showModal();
    updateCropPreview();
  }

  function cancelCropDialog() {
    if (cropRollback) {
      characterImage = cropRollback.image;
      crop = cropRollback.crop ? { ...cropRollback.crop } : null;
    }
    cropRollback = null;
    drag = null;
    cropDialog.close();
    updateImagePreview();
    updateCropPreview();
  }

  function applyCropDialog() {
    if (!crop || $("#apply-crop").disabled) return;
    cropRollback = null;
    cropDialog.close();
    updateImagePreview();
  }

  function removeCharacterImage() {
    characterImage = null;
    crop = null;
    cropRollback = null;
    drag = null;
    if (cropDialog.open) cropDialog.close();
    updateImagePreview();
    updateCropPreview();
  }

  function getCropImageBounds() {
    const frame = $("#crop-frame").getBoundingClientRect();
    const image = $("#crop-image");
    if (!frame.width || !frame.height || !image.naturalWidth || !image.naturalHeight) {
      return { left: 0, top: 0, width: 0, height: 0 };
    }
    const scale = Math.min(frame.width / image.naturalWidth, frame.height / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    return {
      left: (frame.width - width) / 2,
      top: (frame.height - height) / 2,
      width,
      height
    };
  }

  function updateManualPreview() {
    const preview = $("#manual-preview");
    if (!manualArtwork) {
      preview.hidden = true;
      preview.replaceChildren();
      return;
    }
    preview.hidden = false;
    preview.innerHTML = `<img src="${escapeHtml(manualArtwork)}" alt="ジャケットプレビュー">`;
  }

  function readImageFile(file, maxDimension, quality) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("画像ファイルを選択してください。"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("画像を読み込めませんでした。"));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("画像を読み込めませんでした。"));
        image.onload = () => {
          const ratio = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        image.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  async function searchSongs() {
    clearTimeout(searchTimer);
    const term = $("#song-query").value.trim();
    if (!term) {
      showToast("曲名かアーティスト名を入力してください。");
      return;
    }
    if (searchController) searchController.abort();
    searchController = new AbortController();
    const controller = searchController;
    resultBox.dataset.state = "loading";
    resultBox.innerHTML = '<div class="result-message">曲を探しています…</div>';
    try {
      const catalogs = ["JP", "US", "Deezer"];
      const marketRequests = await Promise.allSettled(catalogs.map(async (catalog) => {
        if (catalog === "Deezer") {
          const url = `https://api.deezer.com/search/track?q=${encodeURIComponent(term)}&limit=50&output=jsonp`;
          const data = await requestJsonp(url, controller.signal);
          return (data.data || []).map((item) => ({
            trackId: `deezer-${item.id}`,
            trackName: item.title,
            artistName: item.artist && item.artist.name,
            artworkUrl100: item.album && item.album.cover_xl,
            trackViewUrl: item.link,
            catalogCountry: catalog
          }));
        }
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=50&country=${catalog}`;
        const data = await requestJsonp(url, controller.signal);
        return (data.results || []).map((item) => ({ ...item, catalogCountry: catalog }));
      }));
      if (controller.signal.aborted) return;
      const failedCatalogs = marketRequests.reduce((failed, request, index) => {
        if (request.status === "rejected") failed.push(catalogs[index]);
        return failed;
      }, []);
      if (failedCatalogs.length === catalogs.length) {
        resultBox.dataset.state = "error";
        resultBox.innerHTML = '<div class="result-message">Apple / Deezer のカタログに接続できませんでした。通信環境を確認して再検索してください。</div>';
        console.error("All song catalogs failed:", marketRequests.map((request) => request.status === "rejected" ? request.reason : null));
        return;
      }
      const query = term.toLocaleLowerCase();
      const relevance = (item) => {
        const title = String(item.trackName || "").toLocaleLowerCase();
        const artist = String(item.artistName || "").toLocaleLowerCase();
        if (artist === query) return 0;
        if (title === query) return 1;
        if (artist.startsWith(query)) return 2;
        if (title.startsWith(query)) return 3;
        if (artist.includes(query)) return 4;
        if (title.includes(query)) return 5;
        return 6;
      };
      const seen = new Set();
      const results = [];
      marketRequests.forEach((request) => {
        if (request.status !== "fulfilled") return;
        const catalogResults = request.value.filter((item) => {
          const key = `${item.trackName || ""}|${item.artistName || ""}`.toLowerCase().replace(/\s+/g, " ").trim();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        catalogResults.sort((first, second) => relevance(first) - relevance(second));
        results.push(...catalogResults);
      });
      results.sort((first, second) => relevance(first) - relevance(second));
      if (results.length === 0) {
        resultBox.dataset.state = failedCatalogs.length ? "error" : "empty";
        const message = failedCatalogs.length
          ? `カタログの一部（${failedCatalogs.join("・")}）に接続できず、曲も見つかりませんでした。通信を確認して再検索してください。`
          : "曲が見つかりませんでした。別の言葉で検索してみてください。";
        resultBox.innerHTML = `<div class="result-message">${message}</div>`;
        return;
      }
      resultBox.innerHTML = "";
      if (failedCatalogs.length) {
        const notice = document.createElement("div");
        notice.className = "result-message";
        notice.textContent = `一部のカタログ（${failedCatalogs.join("・")}）には接続できませんでした。取得できた結果を表示しています。`;
        resultBox.append(notice);
      }
      results.slice(0, 30).forEach((item) => {
        const song = {
          title: item.trackName,
          artist: item.artistName,
          artwork: item.artworkUrl100 ? item.artworkUrl100.replace("100x100bb", "500x500bb") : "",
          url: item.trackViewUrl || "",
          catalogCountry: item.catalogCountry
        };
        const button = document.createElement("button");
        button.type = "button";
        button.className = "result-item";
        button.innerHTML = `
          ${song.artwork ? `<img src="${escapeHtml(song.artwork)}" alt="" loading="lazy">` : '<span class="result-art-placeholder">♫</span>'}
          <span class="result-copy"><strong>${escapeHtml(song.title)}</strong><span>${escapeHtml(song.artist)} · ${song.catalogCountry === "Deezer" ? "Deezer" : `${song.catalogCountry} Store`}</span></span>
          <span class="result-select" aria-hidden="true">＋</span>`;
        button.addEventListener("click", () => {
          setSong(song);
          showToast("イメージソングを選択しました。");
        });
        resultBox.append(button);
      });
      resultBox.dataset.state = "success";
    } catch (error) {
      if (error.name === "AbortError") return;
      console.error("Song search failed:", error);
      resultBox.dataset.state = "error";
      resultBox.innerHTML = '<div class="result-message">検索できませんでした。通信を確認するか、「自分で入力」をお試しください。</div>';
    }
  }

  function deleteCharacter(id) {
    if (!window.confirm("このキャラクターカードを削除しますか？")) return;
    characters = characters.filter((character) => character.id !== id);
    saveCharacters();
    render();
    showToast("カードを削除しました。");
  }

  function drawArtwork(context, image, x, y, width, height) {
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    context.fillStyle = "#e7ebe4";
    context.fillRect(x, y, width, height);
    context.drawImage(
      image,
      x + (width - drawWidth) / 2,
      y + (height - drawHeight) / 2,
      drawWidth,
      drawHeight
    );
  }

  function wrapCanvasText(context, text, maxWidth) {
    const lines = [];
    let line = "";
    for (const character of Array.from(String(text || ""))) {
      if (character === "\n") {
        lines.push(line);
        line = "";
        continue;
      }
      if (line && context.measureText(line + character).width > maxWidth) {
        lines.push(line);
        line = character;
      } else {
        line += character;
      }
    }
    if (line || !lines.length) lines.push(line);
    return lines;
  }

  function wrapCanvasRuns(context, runs, maxWidth) {
    const lines = [[]];
    let lineWidth = 0;
    runs.forEach((run) => {
      const characters = Array.from(run.text);
      characters.forEach((character, index) => {
        const marginLeft = index === 0 ? run.marginLeft || 0 : 0;
        const marginRight = index === characters.length - 1 ? run.marginRight || 0 : 0;
        context.font = run.font;
        const width = context.measureText(character).width + marginLeft + marginRight;
        if (lineWidth && lineWidth + width > maxWidth) {
          lines.push([]);
          lineWidth = 0;
        }
        lines[lines.length - 1].push({ ...run, text: character, marginLeft, marginRight });
        lineWidth += width;
      });
    });
    return lines;
  }

  function drawCrop(context, image, x, y, width, height, selection) {
    context.save();
    const cropArea = selection && Number.isFinite(selection.width) && Number.isFinite(selection.height)
      ? selection
      : defaultCrop(image.naturalWidth, image.naturalHeight);
    context.drawImage(
      image,
      cropArea.x * image.naturalWidth,
      cropArea.y * image.naturalHeight,
      cropArea.width * image.naturalWidth,
      cropArea.height * image.naturalHeight,
      x,
      y,
      width,
      height
    );
    context.restore();
  }

  function loadCanvasImage(source) {
    return new Promise((resolve, reject) => {
      if (!source) return resolve(null);
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("書き出し用の画像を読み込めませんでした。"));
      image.src = source;
    });
  }

  async function exportCollection() {
    const exportCharacters = getVisibleCharacters();
    if (!exportCharacters.length) return;
    const columns = Math.min(6, exportCharacters.length);
    const cardWidth = 270, artHeight = 270, gapX = 22, gapY = 25, padding = 48, titleHeight = 92;
    const rows = Math.ceil(exportCharacters.length / columns);
    await document.fonts.ready;
    const measureCanvas = document.createElement("canvas");
    const measureContext = measureCanvas.getContext("2d");
    const textLayouts = exportCharacters.map((character) => {
      const nameLines = wrapCanvasRuns(measureContext, [
        { text: character.name || "", font: "700 11px 'Noto Sans JP', sans-serif", color: "#283533" },
        { text: "/", font: "8px 'DM Sans', 'Noto Sans JP', sans-serif", color: "#a3ada5", marginLeft: 1, marginRight: 1 },
        { text: character.scenario || "", font: "9px 'DM Sans', 'Noto Sans JP', sans-serif", color: "#919b95" }
      ], cardWidth - 30);
      measureContext.font = "600 13px 'Noto Sans JP', sans-serif";
      const songLines = wrapCanvasText(measureContext, (character.song && character.song.title) || "イメージソング未設定", cardWidth - 30);
      measureContext.font = "10px 'Noto Sans JP', sans-serif";
      const artistLines = wrapCanvasText(measureContext, (character.song && character.song.artist) || "", cardWidth - 30);
      const infoHeight = Math.max(87, 48 + nameLines.length * 11 + songLines.length * 15 + artistLines.length * 12);
      return { nameLines, songLines, artistLines, infoHeight };
    });
    const rowInfoHeights = Array.from({ length: rows }, (_, row) =>
      Math.max(...textLayouts.slice(row * columns, (row + 1) * columns).map((layout) => layout.infoHeight))
    );
    const rowTops = [];
    let nextRowTop = padding + titleHeight;
    rowInfoHeights.forEach((infoHeight) => {
      rowTops.push(nextRowTop);
      nextRowTop += artHeight + infoHeight + gapY;
    });
    const canvas = document.createElement("canvas");
    canvas.width = padding * 2 + columns * cardWidth + (columns - 1) * gapX;
    canvas.height = padding + nextRowTop - (rowInfoHeights.length ? gapY : 0);
    const context = canvas.getContext("2d");
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim() || "#d2f758";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.textAlign = "center";
    context.fillStyle = "#2c4140";
    context.font = "700 22px 'Noto Sans JP', sans-serif";
    context.fillText("CharaTune", canvas.width / 2, padding + 20);
    context.fillStyle = "#67817b";
    context.font = "500 10px 'DM Sans', sans-serif";
    context.fillText("MY COLLECTION  ·  " + String(exportCharacters.length).padStart(2, "0") + " CHARACTERS", canvas.width / 2, padding + 44);

    try {
      for (let index = 0; index < exportCharacters.length; index += 1) {
        const character = exportCharacters[index];
        const layout = textLayouts[index];
        const x = padding + (index % columns) * (cardWidth + gapX);
        const y = rowTops[Math.floor(index / columns)];
        const infoHeight = layout.infoHeight;
        context.fillStyle = "#ffffff";
        context.fillRect(x, y, cardWidth, artHeight + infoHeight);
        const coverSource = character.song && character.song.artwork;
        if (coverSource) {
          const cover = await loadCanvasImage(coverSource);
          drawArtwork(context, cover, x, y, cardWidth, artHeight);
        } else {
          context.fillStyle = "#e8eee8";
          context.fillRect(x, y, cardWidth, artHeight);
          context.fillStyle = "#8aa08e";
          context.textAlign = "center";
          context.font = "40px serif";
          context.fillText("♫", x + cardWidth / 2, y + artHeight / 2 + 12);
        }
        context.fillStyle = "#eef5ee";
        context.fillRect(x, y + artHeight, cardWidth, infoHeight);
        context.fillStyle = character.color || colors[0].value;
        context.fillRect(x, y + artHeight, cardWidth, 3);
        if (character.image) {
          const portrait = await loadCanvasImage(character.image);
          context.save();
          context.globalAlpha = 0.13;
          const portraitWidth = 80.18;
          const portraitHeight = 84;
          drawCrop(context, portrait, x + cardWidth - portraitWidth, y + artHeight + infoHeight - portraitHeight, portraitWidth, portraitHeight, character.crop);
          context.restore();
        }
        context.textAlign = "left";
        let textY = y + artHeight + 28;
        layout.nameLines.forEach((line) => {
          let textX = x + 15;
          line.forEach((part) => {
            context.font = part.font;
            context.fillStyle = part.color;
            textX += part.marginLeft;
            context.fillText(part.text, textX, textY);
            textX += context.measureText(part.text).width + part.marginRight;
          });
          textY += 11;
        });
        textY += 10;
        context.fillStyle = "#394943";
        context.font = "600 13px 'Noto Sans JP', sans-serif";
        layout.songLines.forEach((line) => {
          context.fillText(line, x + 15, textY, cardWidth - 30);
          textY += 15;
        });
        textY += 4;
        context.fillStyle = "#89968e";
        context.font = "10px 'Noto Sans JP', sans-serif";
        layout.artistLines.forEach((line) => {
          context.fillText(line, x + 15, textY, cardWidth - 30);
          textY += 12;
        });
      }
      const link = document.createElement("a");
      link.download = "CharaTune_img.png";
      link.href = canvas.toDataURL("image/png");
      link.click();
      showToast("イメソン帳を画像に保存しました。");
    } catch (error) {
      console.error("Could not export image:", error);
      showToast("画像を書き出せませんでした。ジャケット画像を確認してください。");
    }
  }

  grid.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button, input, a")) return;
    const card = event.target.closest(".song-card");
    if (!card) return;
    event.preventDefault();
    if (window.getSelection) window.getSelection().removeAllRanges();
    cardPointerDrag = {
      card,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: 0,
      offsetY: 0,
      active: false
    };
  });

  window.addEventListener("pointermove", (event) => {
    if (!cardPointerDrag || cardPointerDrag.pointerId !== event.pointerId) return;
    const drag = cardPointerDrag;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
      drag.active = true;
      draggedCharacterId = drag.card.dataset.characterId;
      const rect = drag.card.getBoundingClientRect();
      drag.offsetX = drag.startX - rect.left;
      drag.offsetY = drag.startY - rect.top;
      const cardsBeforeMove = [...grid.querySelectorAll(".song-card")];
      const oldRects = new Map(cardsBeforeMove.map((item) => [item, item.getBoundingClientRect()]));
      drag.placeholder = document.createElement("div");
      drag.placeholder.className = "drag-placeholder";
      drag.placeholder.style.width = `${rect.width}px`;
      drag.placeholder.style.height = `${rect.height}px`;
      grid.insertBefore(drag.placeholder, drag.card);
      drag.placeholderIndex = cardsBeforeMove.indexOf(drag.card);
      drag.card.classList.add("dragging");
      drag.card.style.position = "fixed";
      drag.card.style.left = `${rect.left}px`;
      drag.card.style.top = `${rect.top}px`;
      drag.card.style.width = `${rect.width}px`;
      drag.card.style.height = `${rect.height}px`;
      drag.card.style.margin = "0";
      document.body.append(drag.card);
      cardsBeforeMove.forEach((item) => {
        if (item === drag.card) return;
        const oldRect = oldRects.get(item);
        const newRect = item.getBoundingClientRect();
        const dx = oldRect.left - newRect.left;
        const dy = oldRect.top - newRect.top;
        if (!dx && !dy) return;
        item.style.transition = "none";
        item.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        item.getBoundingClientRect();
        requestAnimationFrame(() => {
          item.style.transition = "transform 180ms cubic-bezier(.2,.75,.25,1)";
          item.style.transform = "";
        });
      });
      drag.card.setPointerCapture(event.pointerId);
    }
    event.preventDefault();

    drag.card.style.left = `${event.clientX - drag.offsetX}px`;
    drag.card.style.top = `${event.clientY - drag.offsetY}px`;

    const cards = [...grid.querySelectorAll(".song-card")];
    if (!cards.length) return;

    const cardRects = cards.map((card) => ({ card, rect: card.getBoundingClientRect() }));
    cardRects.sort((a, b) => {
      const rowGap = Math.min(a.rect.height, b.rect.height) * 0.5;
      if (Math.abs(a.rect.top - b.rect.top) > rowGap) return a.rect.top - b.rect.top;
      return a.rect.left - b.rect.left;
    });

    let nearestRowTop = cardRects[0].rect.top;
    let nearestRowDistance = Infinity;
    const rowGroups = [];
    cardRects.forEach((item) => {
      const row = rowGroups.find((group) =>
        Math.abs(group.top - item.rect.top) < item.rect.height * 0.5
      );
      if (row) row.items.push(item);
      else rowGroups.push({ top: item.rect.top, items: [item] });
    });
    rowGroups.forEach((group) => {
      const rowCenterY = group.items.reduce((sum, item) => sum + item.rect.top + item.rect.height / 2, 0) / group.items.length;
      const distance = Math.abs(event.clientY - rowCenterY);
      if (distance < nearestRowDistance) {
        nearestRowDistance = distance;
        nearestRowTop = group.top;
      }
    });

    const rowCards = cardRects
      .filter((item) => Math.abs(item.rect.top - nearestRowTop) < item.rect.height * 0.5)
      .sort((a, b) => a.rect.left - b.rect.left);

    let insertionIndex = cardRects.indexOf(cardRects.find((item) => item.card === rowCards[0].card));
    for (const item of rowCards) {
      const midpoint = item.rect.left + item.rect.width / 2;
      if (event.clientX < midpoint) {
        insertionIndex = cardRects.indexOf(item);
        break;
      }
      insertionIndex = cardRects.indexOf(item) + 1;
    }
    insertionIndex = Math.max(0, Math.min(cardRects.length, insertionIndex));

    if (drag.placeholderIndex !== insertionIndex) {
      drag.placeholderIndex = insertionIndex;
      const nextCard = cardRects[insertionIndex] ? cardRects[insertionIndex].card : null;
      const movingCards = [...grid.querySelectorAll(".song-card, .drag-placeholder")];
      const oldRects = new Map(movingCards.map((item) => [item, item.getBoundingClientRect()]));
      if (nextCard) grid.insertBefore(drag.placeholder, nextCard);
      else {
        const addCard = grid.querySelector(".add-card");
        if (addCard) grid.insertBefore(drag.placeholder, addCard);
        else grid.append(drag.placeholder);
      }
      movingCards.forEach((item) => {
        if (item === drag.placeholder) return;
        const oldRect = oldRects.get(item);
        const newRect = item.getBoundingClientRect();
        const dx = oldRect.left - newRect.left;
        const dy = oldRect.top - newRect.top;
        if (!dx && !dy) return;
        item.style.transition = "none";
        item.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        item.getBoundingClientRect();
        requestAnimationFrame(() => {
          item.style.transition = "transform 180ms cubic-bezier(.2,.75,.25,1)";
          item.style.transform = "";
        });
      });
    }
  });

  function finishCardPointerDrag() {
    if (!cardPointerDrag) return;
    if (cardPointerDrag.active) {
      const drag = cardPointerDrag;
      const fixedRect = drag.card.getBoundingClientRect();
      drag.card.classList.remove("dragging", "drag-over");
      drag.card.style.position = "";
      drag.card.style.left = "";
      drag.card.style.top = "";
      drag.card.style.width = "";
      drag.card.style.height = "";
      drag.card.style.margin = "";
      drag.card.style.transform = "";
      drag.placeholder.replaceWith(drag.card);
      const finalRect = drag.card.getBoundingClientRect();
      const dx = fixedRect.left - finalRect.left;
      const dy = fixedRect.top - finalRect.top;
      if (dx || dy) {
        drag.card.style.transition = "none";
        drag.card.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(.98)`;
        drag.card.getBoundingClientRect();
        requestAnimationFrame(() => {
          drag.card.style.transition = "transform 180ms cubic-bezier(.2,.75,.25,1)";
          drag.card.style.transform = "";
          setTimeout(() => { drag.card.style.transition = ""; }, 190);
        });
      }
      const order = [...grid.querySelectorAll(".song-card")].map((card) => card.dataset.characterId).filter(Boolean);
      const byId = new Map(characters.map((character) => [character.id, character]));
      const visibleIds = new Set(order);
      const reorderedVisible = order.map((id) => byId.get(id)).filter(Boolean);
      let visibleIndex = 0;
      characters = characters.map((character) => {
        if (!visibleIds.has(character.id)) return character;
        return reorderedVisible[visibleIndex++] || character;
      });
      saveCharacters();
    }
    cardPointerDrag = null;
    draggedCharacterId = null;
  }

  window.addEventListener("pointerup", finishCardPointerDrag);
  window.addEventListener("pointercancel", finishCardPointerDrag);

  function positionGroupList() {
    const heading = document.querySelector(".collection-heading");
    const toggle = $("#group-list-toggle");
    const panel = $("#group-list-panel");
    if (!heading || !toggle || panel.hidden) return;
    const headingRect = heading.getBoundingClientRect();
    const toggleRect = toggle.getBoundingClientRect();
    const panelWidth = Math.min(panel.offsetWidth || 680, headingRect.width);
    let left = toggleRect.left - headingRect.left;
    left = Math.max(0, Math.min(left, headingRect.width - panelWidth));
    panel.style.left = `${left}px`;
    panel.style.right = "auto";
    panel.style.top = `${toggleRect.bottom - headingRect.top + 8}px`;
  }

  $("#first-add-button").addEventListener("click", () => openEditor());
  $("#heading-add-button").addEventListener("click", () => openEditor());
  $("#group-list-toggle").addEventListener("click", () => {
    const panel = $("#group-list-panel");
    const expanded = panel.hidden;
    panel.hidden = !expanded;
    $("#group-list-toggle").setAttribute("aria-expanded", String(expanded));
    if (expanded) requestAnimationFrame(positionGroupList);
  });
  document.addEventListener("pointerdown", (event) => {
    const panel = $("#group-list-panel");
    const toggle = $("#group-list-toggle");
    if (!panel.hidden && !panel.contains(event.target) && !toggle.contains(event.target)) {
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
    }
    const editorPanel = $("#editor-group-popover");
    const editorToggle = $("#editor-group-toggle");
    if (!editorPanel.hidden && !editorPanel.contains(event.target) && !editorToggle.contains(event.target)) {
      editorPanel.hidden = true;
      editorToggle.setAttribute("aria-expanded", "false");
    }
  });
  $("#group-create-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("#new-group-name");
    const group = createGroup(input.value);
    if (group) input.value = "";
  });
  $("#editor-group-toggle").addEventListener("click", () => {
    const panel = $("#editor-group-popover");
    const expanded = panel.hidden;
    panel.hidden = !expanded;
    $("#editor-group-toggle").setAttribute("aria-expanded", String(expanded));
  });
  $("#editor-create-group-button").addEventListener("click", () => {
    const input = $("#editor-new-group-name");
    const group = createGroup(input.value);
    if (group) {
      editingGroupIds.add(group.id);
      input.value = "";
      renderEditorGroups();
    }
  });
  $("#editor-new-group-name").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      $("#editor-create-group-button").click();
    }
  });
  $("#export-button").addEventListener("click", exportCollection);
  $("#clear-button").addEventListener("click", () => {
    if (!window.confirm("すべてのパネルが削除されます。よろしいですか？")) return;
    characters = [];
    saveCharacters();
    render();
  });
  $("#close-dialog").addEventListener("click", () => dialog.close());
  $("#cancel-button").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  $("#adjust-crop").addEventListener("click", () => openCropDialog());
  $("#close-crop-dialog").addEventListener("click", cancelCropDialog);
  $("#cancel-crop").addEventListener("click", cancelCropDialog);
  $("#apply-crop").addEventListener("click", applyCropDialog);
  $("#remove-image").addEventListener("click", removeCharacterImage);
  $("#remove-image-from-crop").addEventListener("click", removeCharacterImage);
  cropDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    cancelCropDialog();
  });
  cropDialog.addEventListener("click", (event) => {
    if (event.target === cropDialog) cancelCropDialog();
  });
  $("#search-tab").addEventListener("click", () => switchSongTab(false));
  $("#manual-tab").addEventListener("click", () => switchSongTab(true));
  $("#color-control").addEventListener("input", (event) => changeHue(event.target.value));
  $("#custom-color").addEventListener("input", (event) => updateColorPicker(event.target.value));
  $("#theme-color-code").addEventListener("input", (event) => {
    const color = normalizeHexCode(event.target.value);
    event.target.classList.toggle("invalid", !color);
    if (color) updateColorPicker(color);
  });
  $("#theme-color-code").addEventListener("change", (event) => {
    const color = normalizeHexCode(event.target.value);
    if (color) updateColorPicker(color);
    else updateColorPicker(selectedColor);
  });
  $("#background-color").addEventListener("input", (event) => applyBackground(event.target.value, true));
  $("#search-button").addEventListener("click", searchSongs);
  $("#song-query").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchSongs();
    }
  });
  $("#song-query").addEventListener("input", () => {
    clearTimeout(searchTimer);
    if (searchController) searchController.abort();
    resultBox.replaceChildren();
    resultBox.dataset.state = "";
    if ($("#song-query").value.trim().length >= 3) searchTimer = setTimeout(searchSongs, 600);
  });
  $("#character-image").addEventListener("change", async (event) => {
    const previousImage = characterImage;
    const previousCrop = crop ? { ...crop } : null;
    try {
      characterImage = await readImageFile(event.target.files[0], 1400, 0.86);
      crop = null;
      updateImagePreview();
      openCropDialog({ image: previousImage, crop: previousCrop });
    } catch (error) {
      showToast(error.message);
    }
    event.target.value = "";
  });
  $("#manual-artwork").addEventListener("change", async (event) => {
    try {
      manualArtwork = await readImageFile(event.target.files[0], 900, 0.82);
      updateManualPreview();
      if (selectedSong) setSong({ ...selectedSong, artwork: manualArtwork, manualArtwork });
    } catch (error) {
      showToast(error.message);
    }
    event.target.value = "";
  });
  $("#crop-selection").addEventListener("pointerdown", (event) => {
    if (!characterImage || !crop) return;
    const bounds = getCropImageBounds();
    if (!bounds.width || !bounds.height) return;
    const handle = event.target instanceof Element ? event.target.closest(".crop-handle") : null;
    const directionX = handle && (handle.classList.contains("top-left") || handle.classList.contains("bottom-left")) ? -1 : 1;
    const directionY = handle && (handle.classList.contains("top-left") || handle.classList.contains("top-right")) ? -1 : 1;
    drag = {
      mode: handle ? "resize" : "move",
      startX: event.clientX,
      startY: event.clientY,
      x: crop.x,
      y: crop.y,
      width: crop.width,
      height: crop.height,
      directionX,
      directionY,
      anchorX: directionX < 0 ? crop.x + crop.width : crop.x,
      anchorY: directionY < 0 ? crop.y + crop.height : crop.y,
      bounds
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  });
  $("#crop-selection").addEventListener("pointermove", (event) => {
    if (!drag) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (drag.mode === "resize") {
      const widthPerHeight = cropAspect / (drag.bounds.width / drag.bounds.height);
      const widthFromX = drag.width + drag.directionX * deltaX / drag.bounds.width;
      const widthFromY = (drag.height + drag.directionY * deltaY / drag.bounds.height) * widthPerHeight;
      const requestedWidth = Math.abs(deltaX) >= Math.abs(deltaY) ? widthFromX : widthFromY;
      const horizontalLimit = drag.directionX < 0 ? drag.anchorX : 1 - drag.anchorX;
      const verticalLimit = (drag.directionY < 0 ? drag.anchorY : 1 - drag.anchorY) * widthPerHeight;
      const maxWidth = Math.min(horizontalLimit, verticalLimit);
      if (maxWidth <= 0) return;
      const width = Math.max(Math.min(0.025, maxWidth), Math.min(maxWidth, requestedWidth));
      const height = width / widthPerHeight;
      crop = {
        x: drag.directionX < 0 ? drag.anchorX - width : drag.anchorX,
        y: drag.directionY < 0 ? drag.anchorY - height : drag.anchorY,
        width,
        height
      };
    } else {
      crop.x = Math.max(0, Math.min(1 - crop.width, drag.x + deltaX / drag.bounds.width));
      crop.y = Math.max(0, Math.min(1 - crop.height, drag.y + deltaY / drag.bounds.height));
    }
    updateCropPreview();
  });
  $("#crop-selection").addEventListener("pointerup", () => { drag = null; });
  $("#crop-selection").addEventListener("pointercancel", () => { drag = null; });
  $("#crop-selection").addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!moves[event.key] || !crop) return;
    event.preventDefault();
    crop.x = Math.max(0, Math.min(1 - crop.width, crop.x + moves[event.key][0]));
    crop.y = Math.max(0, Math.min(1 - crop.height, crop.y + moves[event.key][1]));
    updateCropPreview();
  });
  window.addEventListener("resize", () => {
    positionGroupList();
    grid.querySelectorAll(".song-card").forEach((card) => {
      const character = characters.find((item) => item.id === card.dataset.characterId);
      const frame = card.querySelector(".card-character-window");
      if (!character || !frame) return;
      const bounds = frame.getBoundingClientRect();
      frame.querySelector("img").style.cssText = getCropImageStyles(character.crop, bounds.width, bounds.height);
    });
    if (cropDialog.open && characterImage) updateCropPreview();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    let currentSong = selectedSong && !songRemoved ? { ...selectedSong } : null;
    if (switchManualWasUsed()) {
      const title = $("#manual-title").value.trim();
      const artist = $("#manual-artist").value.trim();
      currentSong = title || artist ? {
        title: title || "Untitled",
        artist,
        artwork: manualArtwork || "",
        manualArtwork: manualArtwork || ""
      } : null;
    }
    const existing = editingId ? characters.find((item) => item.id === editingId) : null;
    const character = {
      id: editingId || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
      name: $("#character-name").value.trim(),
      scenario: $("#scenario-name").value.trim(),
      color: selectedColor,
      image: characterImage,
      crop: crop ? { ...crop } : null,
      groupIds: [...editingGroupIds].filter((groupId) => groups.some((group) => group.id === groupId)),
      song: currentSong || (!songRemoved && !switchManualWasUsed() && existing ? existing.song : null)
    };
    if (editingId) characters = characters.map((item) => item.id === editingId ? character : item);
    else characters.push(character);
    saveCharacters();
    render();
    dialog.close();
    showToast(editingId ? "カードを更新しました。" : "キャラクターを追加しました。");
  });

  function switchManualWasUsed() {
    return !$("#manual-panel").hidden;
  }

  applyBackground(loadBackground());
  renderGroupControls();
  render();
})();
