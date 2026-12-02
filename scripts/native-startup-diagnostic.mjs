import { launch } from './native-driver.mjs';
const began=performance.now();
let app;
try { app=await launch({startupTimeout:90000});console.log(JSON.stringify({readyMs:performance.now()-began,ui:await app.evaluate('document.body.innerText')})); }
finally {if(app)await app.close();}
