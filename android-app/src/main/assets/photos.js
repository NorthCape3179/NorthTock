(() => {
  const validId = /^[0-9a-f]{32}$/;
  const byId = (id) => document.getElementById(id);
  const requests = new Map();
  let nextRequest = 0;

  function list(photos) {
    return Array.isArray(photos) ? photos.filter((id) => typeof id === "string" && validId.test(id)) : [];
  }

  function url(id, preview) {
    return "/photos/" + id + (preview ? "-thumb.jpg" : ".jpg");
  }

  function image(id, alt = "") {
    const img = document.createElement("img");
    img.src = url(id, true);
    img.alt = alt;
    img.loading = "lazy";
    img.decoding = "async";
    return img;
  }

  function close() {
    const dialog = byId("photo-viewer");
    if (!dialog.open) return false;
    dialog.close();
    return true;
  }

  function view(id) {
    const dialog = byId("photo-viewer");
    byId("full-photo").src = url(id, false);
    if (!dialog.open) dialog.showModal();
  }

  function cover(photos) {
    const id = list(photos)[0];
    if (!id) return null;
    const img = image(id);
    img.className = "entry-photo-cover";
    return img;
  }

  function render(container, photos, remove) {
    const ids = list(photos);
    container.hidden = ids.length === 0;
    container.replaceChildren(...ids.map((id, index) => {
      const item = document.createElement("div");
      item.className = "entry-photo";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "entry-photo-open";
      open.setAttribute("aria-label", "查看照片 " + (index + 1));
      open.append(image(id));
      open.addEventListener("click", () => view(id));
      item.append(open);
      if (remove) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "entry-photo-remove";
        button.textContent = "×";
        button.setAttribute("aria-label", "移除照片 " + (index + 1));
        button.addEventListener("click", () => remove(id));
        item.append(button);
      }
      return item;
    }));
  }

  function editor(root, onChange) {
    const gallery = root.querySelector(".entry-photo-grid");
    const add = root.querySelector("[data-add-photo]");
    const status = root.querySelector(".entry-photo-status");
    let photos = [];
    let request;

    function message(text = "") {
      status.textContent = text;
      status.hidden = !text;
    }

    function update() {
      render(gallery, photos, (id) => {
        photos = photos.filter((value) => value !== id);
        update();
        onChange?.();
      });
      add.disabled = request != null;
    }

    add.addEventListener("click", () => {
      request = ++nextRequest;
      message("正在导入照片…");
      update();
      requests.set(request, (added, failed) => {
        request = undefined;
        photos = [...new Set([...photos, ...list(added)])];
        message(failed ? failed + " 张照片未能导入，请重试。" : "");
        update();
        onChange?.();
      });
      const token = request;
      try { window.KelianNative.pickPhotos(token); }
      catch (error) { window.kelianPhotoResult(token, [], 1); }
    });

    return {
      set(value) {
        if (request != null) requests.delete(request);
        request = undefined;
        photos = list(value);
        message();
        update();
      },
      read() { return [...photos]; },
      ready() {
        if (request == null) return true;
        message("照片正在导入，请稍等。");
        return false;
      }
    };
  }

  window.kelianPhotoResult = (token, photos, failed) => {
    const accept = requests.get(token);
    requests.delete(token);
    accept?.(photos, failed);
  };
  byId("close-photo").addEventListener("click", close);
  byId("photo-viewer").addEventListener("close", () => byId("full-photo").removeAttribute("src"));
  window.northTockPhotos = { editor, render, cover, list, close };
})();
