const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const projectRoot = path.resolve(__dirname, '..');
const jsonPath = path.join(projectRoot, 'reports/results.json');
const outputPath = path.join(projectRoot, 'reports/QA-Regression-Report.pdf');

if (!fs.existsSync(jsonPath)) {
  console.error('JSON report not found:', jsonPath);
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const stats = report.stats;

const tests = [];

function collectTests(suites = []) {
  for (const suite of suites) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const results = test.results || [];
        const result = results[results.length - 1] || {};

        let status = 'Failed';

        if (test.status === 'expected') status = 'Passed';
        else if (test.status === 'skipped') status = 'Skipped';
        else if (test.status === 'flaky') status = 'Flaky';

        tests.push({
          title: spec.title,
          suite: suite.title,
          status,
          duration: result.duration || 0,
          attachments: results.flatMap(r => r.attachments || []),
          errors: results.flatMap(r => r.errors || [])
        });
      }
    }

    collectTests(suite.suites || []);
  }
}

collectTests(report.suites);

fs.mkdirSync(path.dirname(outputPath), { recursive: true });

const doc = new PDFDocument({
  size: 'A4',
  margins: {
    top: 45,
    bottom: 45,
    left: 45,
    right: 45
  },
  bufferPages: true
});

const stream = fs.createWriteStream(outputPath);
doc.pipe(stream);

function addHeading(text) {
  doc.moveDown(0.5);
  doc.fontSize(16).font('Helvetica-Bold').text(text);
  doc.moveDown(0.5);
}

function checkSpace(height = 80) {
  if (doc.y + height > doc.page.height - 55) {
    doc.addPage();
  }
}

// Cover and summary
doc.fontSize(23).font('Helvetica-Bold')
  .text('QA Regression Test Report');

doc.moveDown(0.5);
doc.fontSize(10).font('Helvetica')
  .text('Website: PSA Drupal Staging')
  .text('URL: https://test-psa-dev.pantheonsite.io/')
  .text(`Execution date: ${new Date(stats.startTime).toLocaleString()}`)
  .text(`Total execution time: ${(stats.duration / 1000 / 60).toFixed(2)} minutes`);

addHeading('Execution Summary');

const passed = tests.filter(t => t.status === 'Passed').length;
const failed = tests.filter(t => t.status === 'Failed').length;
const skipped = tests.filter(t => t.status === 'Skipped').length;
const flaky = tests.filter(t => t.status === 'Flaky').length;

doc.fontSize(12).font('Helvetica')
  .text(`Total tests: ${tests.length}`)
  .text(`Passed: ${passed}`)
  .text(`Failed: ${failed}`)
  .text(`Skipped: ${skipped}`)
  .text(`Flaky: ${flaky}`);

addHeading('Test Execution Details');

for (const test of tests) {
  checkSpace(110);

  doc.fontSize(12).font('Helvetica-Bold')
    .text(test.title);

  doc.fontSize(10).font('Helvetica')
    .text(`Suite: ${test.suite}`)
    .text(`Status: ${test.status}`)
    .text(`Duration: ${(test.duration / 1000).toFixed(2)} seconds`);

  const screenshot = test.attachments.find(
    a => a.name === 'screenshot' &&
         a.contentType?.startsWith('image/')
  );

  if (screenshot?.path && fs.existsSync(screenshot.path)) {
    checkSpace(250);

    doc.moveDown(0.5);
    doc.fontSize(10).font('Helvetica-Bold')
      .text('Screenshot Evidence');

    try {
      doc.image(screenshot.path, {
        fit: [490, 230],
        align: 'center'
      });
    } catch (error) {
      doc.fontSize(9).font('Helvetica')
        .text(`Could not embed screenshot: ${error.message}`);
    }
  } else {
    doc.moveDown(0.5);
    doc.fontSize(9).font('Helvetica')
      .text('Screenshot not available.');
  }

  if (test.errors.length > 0) {
    checkSpace(70);

    doc.moveDown(0.5);
    doc.fontSize(10).font('Helvetica-Bold')
      .text('Error Details');

    for (const error of test.errors) {
      doc.fontSize(9).font('Helvetica')
        .text(error.message || 'Error details unavailable');
    }
  }

  doc.moveDown(1);
  doc.moveTo(45, doc.y)
    .lineTo(doc.page.width - 45, doc.y)
    .strokeColor('#cccccc')
    .stroke();

  doc.moveDown(1);
}

doc.end();

stream.on('finish', () => {
  console.log('PDF report generated successfully!');
  console.log('Location:', outputPath);
});

stream.on('error', error => {
  console.error('PDF generation failed:', error);
  process.exitCode = 1;
});