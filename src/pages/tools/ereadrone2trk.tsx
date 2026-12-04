import type {ReactNode} from 'react';
import Layout from '@theme/Layout';
import {translate} from '@docusaurus/Translate';
import Converter from '@site/src/components/ereadrone2trk/Converter';

export default function EreaDrone2Trk(): ReactNode {
  return (
    <Layout
      title={translate({id: 'e2t.title', message: 'EreaDrone to VelociDrone track converter'})}
      description={translate({
        id: 'e2t.description',
        message: 'Convert an EreaDrone track into a VelociDrone .trk in your browser: checkpoints, gate frames, venue platforms and floor markings, with placement controls and a 3D preview.',
      })}>
      <Converter />
    </Layout>
  );
}
