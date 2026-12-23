/** Complete HTML page for a Voice Studio canvas. */
export const buildCanvasDocument = (body, { isPreview = false } = {}) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Voice build</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <style>body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }</style>
</head>
<body class="min-h-screen bg-white text-gray-900">
${body}
  <script>window.lucide && window.lucide.createIcons();</script>${
    isPreview
      ? `
  <script>
    // Links have nowhere to go inside the preview
    document.addEventListener('click', function (event) {
      var link = event.target.closest && event.target.closest('a[href]');
      if (link && link.getAttribute('href').charAt(0) !== '#') event.preventDefault();
    });
    document.addEventListener('submit', function (event) { event.preventDefault(); });
  </script>`
      : ''
  }
</body>
</html>
`;
