import {defineConfig} from 'vite';

export default defineConfig({
 build:{
  rolldownOptions:{
   output:{
    // Avoid an initial waterfall of tiny, independently shared icon chunks.
    // Keep application routes and their data modules split on demand.
    codeSplitting:{groups:[{name:'ui-icons',test:/node_modules[\\/]lucide-react[\\/]/}]},
   },
  },
 },
});
